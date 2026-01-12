// backend/src/services/stockService.ts
import mongoose from 'mongoose';
import { Product } from '../models/Product';
import { StockMovement } from '../models/StockMovement';
import { Alert } from '../models/Alert';
import { databaseManager } from '../config/database';
import logger from '../utils/logger';

export interface StockUpdateParams {
  tenantId: string;
  productId: string;
  variantSku: string;
  quantity: number;
  type: 'purchase' | 'sale' | 'return' | 'adjustment' | 'transfer' | 'writeoff';
  referenceType: 'order' | 'purchase_order' | 'stock_adjustment' | 'transfer' | 'manual';
  referenceId?: string;
  referenceNumber?: string;
  locationFrom?: string;
  locationTo?: string;
  userId: string;
  cost?: number;
  price?: number;
  notes?: string;
}

export interface StockCheckResult {
  available: number;
  reserved: number;
  total: number;
  canFulfill: boolean;
  missing?: number;
}

export class StockService {
  static async checkStockAvailability(
    tenantId: string,
    productId: string,
    variantSku: string,
    requiredQuantity: number
  ): Promise<StockCheckResult> {
    const product = await Product.findOne({
      _id: productId,
      tenantId,
      'variants.sku': variantSku,
      'variants.isActive': true
    });

    if (!product) {
      throw new Error('Product or variant not found');
    }

    const variant = product.variants.find(v => v.sku === variantSku);
    if (!variant) {
      throw new Error('Variant not found');
    }

    const available = variant.stock - variant.reservedStock;
    const canFulfill = available >= requiredQuantity;
    const missing = canFulfill ? 0 : requiredQuantity - available;

    return {
      available,
      reserved: variant.reservedStock,
      total: variant.stock,
      canFulfill,
      missing
    };
  }

  static async updateStock(params: StockUpdateParams): Promise<{
    success: boolean;
    newStock: number;
    movementId?: string;
    message?: string;
  }> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      // 1. Find and lock the product
      const product = await Product.findOne({
        _id: params.productId,
        tenantId: params.tenantId,
        'variants.sku': params.variantSku
      }).session(session);

      if (!product) {
        throw new Error('Product or variant not found');
      }

      const variantIndex = product.variants.findIndex(v => v.sku === params.variantSku);
      if (variantIndex === -1) {
        throw new Error('Variant not found');
      }

      const variant = product.variants[variantIndex];
      const previousStock = variant.stock;
      
      // Calculate new stock based on movement type
      let newStock = previousStock;
      
      switch (params.type) {
        case 'purchase':
        case 'return':
        case 'adjustment':
          // Positive quantity increases stock
          newStock = previousStock + params.quantity;
          break;
          
        case 'sale':
        case 'transfer':
        case 'writeoff':
          // Negative quantity decreases stock
          newStock = previousStock - params.quantity;
          
          // Check for negative stock
          if (newStock < 0) {
            throw new Error(`Insufficient stock. Available: ${variant.stock - variant.reservedStock}, Required: ${params.quantity}`);
          }
          break;
      }

      // 2. Update variant stock
      product.variants[variantIndex].stock = newStock;
      product.variants[variantIndex].lastStockUpdate = new Date();
      
      // If it's a sale, update reserved stock if needed
      if (params.type === 'sale' && variant.reservedStock >= params.quantity) {
        product.variants[variantIndex].reservedStock -= params.quantity;
      }
      
      await product.save({ session });

      // 3. Create stock movement record
      const movement = new StockMovement({
        tenantId: params.tenantId,
        productId: params.productId,
        variantSku: params.variantSku,
        type: params.type,
        quantity: Math.abs(params.quantity),
        previousStock,
        newStock,
        cost: params.cost || variant.cost,
        price: params.price || variant.price,
        referenceType: params.referenceType,
        referenceId: params.referenceId ? new mongoose.Types.ObjectId(params.referenceId) : undefined,
        referenceNumber: params.referenceNumber,
        locationFrom: params.locationFrom,
        locationTo: params.locationTo,
        userId: params.userId,
        notes: params.notes
      });

      await movement.save({ session });

      // 4. Check for low stock alerts (considering pending POs)
      if (newStock <= variant.reorderLevel) {
        const pendingPOQuantity = await this.getPendingPOQuantity(
          params.tenantId,
          params.productId,
          params.variantSku
        );
        
        const effectiveStock = newStock + pendingPOQuantity;
        
        if (effectiveStock <= variant.reorderLevel) {
          await this.createLowStockAlert(
            params.tenantId,
            product,
            variant,
            newStock,
            pendingPOQuantity,
            params.userId
          );
        }
      }

      await session.commitTransaction();
      logger.info(`Stock updated: ${params.variantSku} ${params.type} ${params.quantity}`);
      
      return {
        success: true,
        newStock,
        movementId: movement._id.toString()
      };

    } catch (error: any) {
      await session.abortTransaction();
      logger.error('Stock update failed:', error);
      
      return {
        success: false,
        newStock: 0,
        message: error.message
      };
    } finally {
      session.endSession();
    }
  }

  static async reserveStock(
    tenantId: string,
    productId: string,
    variantSku: string,
    quantity: number,
    userId: string
  ): Promise<{ success: boolean; reserved: number; message?: string }> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const product = await Product.findOne({
        _id: productId,
        tenantId,
        'variants.sku': variantSku
      }).session(session);

      if (!product) {
        throw new Error('Product or variant not found');
      }

      const variantIndex = product.variants.findIndex(v => v.sku === variantSku);
      if (variantIndex === -1) {
        throw new Error('Variant not found');
      }

      const variant = product.variants[variantIndex];
      const available = variant.stock - variant.reservedStock;
      
      if (available < quantity) {
        throw new Error(`Insufficient available stock. Available: ${available}, Required: ${quantity}`);
      }

      // Reserve the stock
      product.variants[variantIndex].reservedStock += quantity;
      await product.save({ session });

      await session.commitTransaction();
      
      return {
        success: true,
        reserved: quantity
      };

    } catch (error: any) {
      await session.abortTransaction();
      
      return {
        success: false,
        reserved: 0,
        message: error.message
      };
    } finally {
      session.endSession();
    }
  }

  static async releaseReservedStock(
    tenantId: string,
    productId: string,
    variantSku: string,
    quantity: number
  ): Promise<{ success: boolean; released: number; message?: string }> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const product = await Product.findOne({
        _id: productId,
        tenantId,
        'variants.sku': variantSku
      }).session(session);

      if (!product) {
        throw new Error('Product or variant not found');
      }

      const variantIndex = product.variants.findIndex(v => v.sku === variantSku);
      if (variantIndex === -1) {
        throw new Error('Variant not found');
      }

      const variant = product.variants[variantIndex];
      
      if (variant.reservedStock < quantity) {
        throw new Error(`Cannot release more than reserved. Reserved: ${variant.reservedStock}, Requested: ${quantity}`);
      }

      // Release the stock
      product.variants[variantIndex].reservedStock -= quantity;
      await product.save({ session });

      await session.commitTransaction();
      
      return {
        success: true,
        released: quantity
      };

    } catch (error: any) {
      await session.abortTransaction();
      
      return {
        success: false,
        released: 0,
        message: error.message
      };
    } finally {
      session.endSession();
    }
  }

  private static async getPendingPOQuantity(
    tenantId: string,
    productId: string,
    variantSku: string
  ): Promise<number> {
    const { PurchaseOrder } = await import('../models/PurchaseOrder');
    
    try {
      const result = await PurchaseOrder.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            status: { $in: ['confirmed', 'partial'] },
            'items.variantSku': variantSku,
            'items.productId': new mongoose.Types.ObjectId(productId)
          }
        },
        { $unwind: '$items' },
        {
          $match: {
            'items.variantSku': variantSku,
            'items.productId': new mongoose.Types.ObjectId(productId)
          }
        },
        {
          $group: {
            _id: null,
            totalPending: {
              $sum: {
                $subtract: [
                  '$items.quantity',
                  { $add: ['$items.receivedQuantity', '$items.rejectedQuantity'] }
                ]
              }
            }
          }
        }
      ]);

      return result[0]?.totalPending || 0;
    } catch (error) {
      logger.error('Error calculating pending PO quantity:', error);
      return 0;
    }
  }

  private static async createLowStockAlert(
    tenantId: string,
    product: any,
    variant: any,
    currentStock: number,
    pendingPOQuantity: number,
    userId: string
  ): Promise<void> {
    try {
      const alert = new Alert({
        tenantId,
        type: 'low_stock',
        priority: currentStock === 0 ? 'critical' : 'high',
        title: `Low Stock Alert: ${product.name} - ${variant.sku}`,
        message: `Stock level (${currentStock}) is below reorder level (${variant.reorderLevel}). ${pendingPOQuantity > 0 ? `Pending PO: ${pendingPOQuantity}` : ''}`,
        data: {
          productId: product._id,
          productName: product.name,
          variantSku: variant.sku,
          variantAttributes: variant.attributes,
          currentStock,
          reorderLevel: variant.reorderLevel,
          pendingPOQuantity,
          effectiveStock: currentStock + pendingPOQuantity
        },
        readBy: [userId]
      });

      await alert.save();

      // Emit socket event for real-time notification
      const { io } = await import('../config/socket');
      if (io) {
        io.to(`tenant:${tenantId}`).emit('alert:new', {
          type: 'low_stock',
          data: alert
        });
      }

      logger.info(`Low stock alert created for ${product.name} - ${variant.sku}`);
    } catch (error) {
      logger.error('Failed to create low stock alert:', error);
    }
  }

  static async getStockHistory(
    tenantId: string,
    productId?: string,
    variantSku?: string,
    startDate?: Date,
    endDate?: Date,
    page: number = 1,
    limit: number = 50
  ): Promise<{
    movements: any[];
    total: number;
    page: number;
    pages: number;
  }> {
    const query: any = { tenantId };
    
    if (productId) {
      query.productId = new mongoose.Types.ObjectId(productId);
    }
    
    if (variantSku) {
      query.variantSku = variantSku;
    }
    
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = startDate;
      if (endDate) query.createdAt.$lte = endDate;
    }

    const skip = (page - 1) * limit;

    const [movements, total] = await Promise.all([
      StockMovement.find(query)
        .populate('userId', 'name email')
        .populate('productId', 'name')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      StockMovement.countDocuments(query)
    ]);

    return {
      movements,
      total,
      page,
      pages: Math.ceil(total / limit)
    };
  }

  static async getStockValue(tenantId: string): Promise<{
    totalValue: number;
    totalCost: number;
    totalItems: number;
    lowStockValue: number;
  }> {
    const products = await Product.find({ 
      tenantId, 
      isActive: true 
    }).select('variants');

    let totalValue = 0;
    let totalCost = 0;
    let totalItems = 0;
    let lowStockValue = 0;

    products.forEach(product => {
      product.variants.forEach(variant => {
        if (variant.isActive) {
          const variantValue = variant.stock * variant.price;
          const variantCost = variant.stock * variant.cost;
          
          totalValue += variantValue;
          totalCost += variantCost;
          totalItems += variant.stock;
          
          if (variant.stock <= variant.reorderLevel) {
            lowStockValue += variantValue;
          }
        }
      });
    });

    return {
      totalValue,
      totalCost,
      totalItems,
      lowStockValue
    };
  }
}