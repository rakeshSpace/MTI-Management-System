// backend/src/services/orderService.ts
import mongoose from 'mongoose';
import { Order } from '../models/Order';
import { StockService } from './stockService';
import { Alert } from '../models/Alert';
import logger from '../utils/logger';

export interface CreateOrderParams {
  tenantId: string;
  customer: {
    name: string;
    email?: string;
    phone?: string;
    taxId?: string;
  };
  items: Array<{
    productId: string;
    variantSku: string;
    quantity: number;
    unitPrice: number;
    discount?: number;
    notes?: string;
  }>;
  shipping?: {
    method: string;
    cost: number;
    address?: any;
  };
  notes?: string;
  tags?: string[];
  createdBy: string;
  source?: 'web' | 'pos' | 'manual' | 'api';
}

export interface OrderUpdateParams {
  status?: string;
  shipping?: any;
  payments?: any[];
  notes?: string;
  assignedTo?: string;
}

export class OrderService {
  static async createOrder(params: CreateOrderParams): Promise<{
    success: boolean;
    order?: any;
    message?: string;
    errors?: Array<{ productId: string; variantSku: string; message: string }>;
  }> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      // 1. Validate and check stock availability for all items
      const stockErrors: Array<{ productId: string; variantSku: string; message: string }> = [];
      
      for (const item of params.items) {
        const stockCheck = await StockService.checkStockAvailability(
          params.tenantId,
          item.productId,
          item.variantSku,
          item.quantity
        );
        
        if (!stockCheck.canFulfill) {
          stockErrors.push({
            productId: item.productId,
            variantSku: item.variantSku,
            message: `Insufficient stock. Available: ${stockCheck.available}, Required: ${item.quantity}`
          });
        }
      }
      
      if (stockErrors.length > 0) {
        return {
          success: false,
          errors: stockErrors,
          message: 'Some items have insufficient stock'
        };
      }

      // 2. Reserve stock for all items
      for (const item of params.items) {
        const reserveResult = await StockService.reserveStock(
          params.tenantId,
          item.productId,
          item.variantSku,
          item.quantity,
          params.createdBy
        );
        
        if (!reserveResult.success) {
          throw new Error(`Failed to reserve stock for ${item.variantSku}: ${reserveResult.message}`);
        }
      }

      // 3. Create order
      const order = new Order({
        tenantId: params.tenantId,
        customer: params.customer,
        items: params.items.map(item => ({
          productId: item.productId,
          variantSku: item.variantSku,
          productName: '', // Will be populated from product
          variantAttributes: {}, // Will be populated from product
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discount: item.discount || 0,
          totalPrice: item.quantity * item.unitPrice - (item.discount || 0),
          notes: item.notes
        })),
        shipping: params.shipping,
        notes: params.notes,
        tags: params.tags || [],
        source: params.source || 'manual',
        createdBy: params.createdBy,
        status: 'pending'
      });

      // Populate product names and attributes
      const { Product } = await import('../models/Product');
      
      for (let i = 0; i < order.items.length; i++) {
        const product = await Product.findOne({
          _id: order.items[i].productId,
          tenantId: params.tenantId
        });
        
        if (product) {
          const variant = product.variants.find(v => v.sku === order.items[i].variantSku);
          if (variant) {
            order.items[i].productName = product.name;
            order.items[i].variantAttributes = variant.attributes;
          }
        }
      }

      await order.save({ session });

      await session.commitTransaction();
      
      logger.info(`Order created: ${order.orderNumber}`);
      
      return {
        success: true,
        order
      };

    } catch (error: any) {
      await session.abortTransaction();
      logger.error('Order creation failed:', error);
      
      return {
        success: false,
        message: error.message
      };
    } finally {
      session.endSession();
    }
  }

  static async processOrder(
    tenantId: string,
    orderId: string,
    userId: string
  ): Promise<{ success: boolean; message: string }> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const order = await Order.findOne({
        _id: orderId,
        tenantId,
        status: { $in: ['pending', 'confirmed'] }
      }).session(session);

      if (!order) {
        throw new Error('Order not found or already processed');
      }

      // Process each item
      for (const item of order.items) {
        const stockUpdate = await StockService.updateStock({
          tenantId,
          productId: item.productId.toString(),
          variantSku: item.variantSku,
          quantity: item.quantity,
          type: 'sale',
          referenceType: 'order',
          referenceId: orderId,
          referenceNumber: order.orderNumber,
          userId,
          price: item.unitPrice,
          notes: `Order ${order.orderNumber}`
        });

        if (!stockUpdate.success) {
          throw new Error(`Failed to process item ${item.variantSku}: ${stockUpdate.message}`);
        }

        // Release reserved stock
        await StockService.releaseReservedStock(
          tenantId,
          item.productId.toString(),
          item.variantSku,
          item.quantity
        );
      }

      // Update order status
      order.status = 'processing';
      order.assignedTo = new mongoose.Types.ObjectId(userId);
      await order.save({ session });

      await session.commitTransaction();
      
      // Emit socket event
      const { io } = await import('../config/socket');
      if (io) {
        io.to(`tenant:${tenantId}`).emit('order:updated', {
          orderId,
          status: 'processing',
          updatedAt: new Date()
        });
      }
      
      return {
        success: true,
        message: 'Order processed successfully'
      };

    } catch (error: any) {
      await session.abortTransaction();
      
      // Handle partial fulfillment
      if (error.message.includes('Insufficient stock')) {
        const order = await Order.findById(orderId);
        if (order) {
          order.status = 'partial';
          await order.save();
        }
      }

      return {
        success: false,
        message: error.message
      };
    } finally {
      session.endSession();
    }
  }

  static async cancelOrder(
    tenantId: string,
    orderId: string,
    userId: string,
    reason?: string
  ): Promise<{ success: boolean; message: string }> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const order = await Order.findOne({
        _id: orderId,
        tenantId,
        status: { $in: ['pending', 'confirmed', 'processing'] }
      }).session(session);

      if (!order) {
        throw new Error('Order not found or cannot be cancelled');
      }

      // Release reserved stock for all items
      for (const item of order.items) {
        await StockService.releaseReservedStock(
          tenantId,
          item.productId.toString(),
          item.variantSku,
          item.quantity
        );
      }

      // If order was already processing, return stock
      if (order.status === 'processing') {
        for (const item of order.items) {
          await StockService.updateStock({
            tenantId,
            productId: item.productId.toString(),
            variantSku: item.variantSku,
            quantity: item.quantity,
            type: 'return',
            referenceType: 'order',
            referenceId: orderId,
            referenceNumber: order.orderNumber,
            userId,
            notes: `Order cancellation: ${order.orderNumber}`
          });
        }
      }

      // Cancel the order
      order.cancel(new mongoose.Types.ObjectId(userId), reason);
      await order.save({ session });

      await session.commitTransaction();
      
      // Emit socket event
      const { io } = await import('../config/socket');
      if (io) {
        io.to(`tenant:${tenantId}`).emit('order:updated', {
          orderId,
          status: 'cancelled',
          updatedAt: new Date()
        });
      }
      
      return {
        success: true,
        message: 'Order cancelled successfully'
      };

    } catch (error: any) {
      await session.abortTransaction();
      return {
        success: false,
        message: error.message
      };
    } finally {
      session.endSession();
    }
  }

  static async getOrderAnalytics(
    tenantId: string,
    startDate: Date,
    endDate: Date
  ): Promise<{
    totalOrders: number;
    totalRevenue: number;
    averageOrderValue: number;
    ordersByStatus: Record<string, number>;
    revenueByDay: Array<{ date: string; revenue: number; orders: number }>;
    topProducts: Array<{ productId: string; productName: string; variantSku: string; quantity: number; revenue: number }>;
  }> {
    const [
      totalOrders,
      totalRevenueResult,
      ordersByStatus,
      revenueByDay,
      topProducts
    ] = await Promise.all([
      // Total orders
      Order.countDocuments({
        tenantId,
        createdAt: { $gte: startDate, $lte: endDate },
        status: { $ne: 'cancelled' }
      }),
      
      // Total revenue
      Order.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            createdAt: { $gte: startDate, $lte: endDate },
            status: { $nin: ['cancelled', 'refunded'] }
          }
        },
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: '$totalAmount' },
            totalOrders: { $sum: 1 }
          }
        }
      ]),
      
      // Orders by status
      Order.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            createdAt: { $gte: startDate, $lte: endDate }
          }
        },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 }
          }
        }
      ]),
      
      // Revenue by day
      Order.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            createdAt: { $gte: startDate, $lte: endDate },
            status: { $nin: ['cancelled', 'refunded'] }
          }
        },
        {
          $group: {
            _id: {
              $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
            },
            revenue: { $sum: '$totalAmount' },
            orders: { $sum: 1 }
          }
        },
        { $sort: { _id: 1 } }
      ]),
      
      // Top products
      Order.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            createdAt: { $gte: startDate, $lte: endDate },
            status: { $nin: ['cancelled', 'refunded'] }
          }
        },
        { $unwind: '$items' },
        {
          $group: {
            _id: {
              productId: '$items.productId',
              variantSku: '$items.variantSku',
              productName: '$items.productName'
            },
            quantity: { $sum: '$items.quantity' },
            revenue: { $sum: '$items.totalPrice' }
          }
        },
        { $sort: { revenue: -1 } },
        { $limit: 10 },
        {
          $project: {
            productId: '$_id.productId',
            variantSku: '$_id.variantSku',
            productName: '$_id.productName',
            quantity: 1,
            revenue: 1
          }
        }
      ])
    ]);

    const totalRevenue = totalRevenueResult[0]?.totalRevenue || 0;
    const orderCount = totalRevenueResult[0]?.totalOrders || 0;
    
    const statusMap: Record<string, number> = {};
    ordersByStatus.forEach((item: any) => {
      statusMap[item._id] = item.count;
    });

    return {
      totalOrders,
      totalRevenue,
      averageOrderValue: orderCount > 0 ? totalRevenue / orderCount : 0,
      ordersByStatus: statusMap,
      revenueByDay: revenueByDay.map((item: any) => ({
        date: item._id,
        revenue: item.revenue,
        orders: item.orders
      })),
      topProducts
    };
  }
}