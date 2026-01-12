// backend/src/routes/products.ts
import { Router } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import mongoose from 'mongoose';
import { Product } from '../models/Product';
import { StockService } from '../services/stockService';
import { requireAuth, requirePermission } from '../middleware/auth';
import logger from '../utils/logger';

const router = Router();

// Get all products with pagination and filtering
router.get(
  '/',
  requireAuth,
  [
    query('page').optional().isInt({ min: 1 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
    query('category').optional().isString(),
    query('search').optional().isString(),
    query('lowStock').optional().isBoolean(),
    query('active').optional().isBoolean()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const {
        page = 1,
        limit = 50,
        category,
        search,
        lowStock,
        active = true
      } = req.query;

      const skip = (Number(page) - 1) * Number(limit);

      // Build query
      const query: any = { tenantId: req.tenantId };
      
      if (active !== undefined) {
        query.isActive = active === 'true';
      }
      
      if (category) {
        query.category = category;
      }
      
      if (search) {
        query.$or = [
          { name: { $regex: search, $options: 'i' } },
          { description: { $regex: search, $options: 'i' } },
          { 'variants.sku': { $regex: search, $options: 'i' } }
        ];
      }
      
      if (lowStock === 'true') {
        query['variants.stock'] = { $lte: query['variants.reorderLevel'] };
      }

      // Execute query with pagination
      const [products, total] = await Promise.all([
        Product.find(query)
          .populate('supplierId', 'name code')
          .skip(skip)
          .limit(Number(limit))
          .sort({ createdAt: -1 }),
        Product.countDocuments(query)
      ]);

      // Calculate low stock variants
      const productsWithLowStock = products.map(product => {
        const lowStockVariants = product.variants.filter(variant =>
          variant.isActive && variant.stock <= variant.reorderLevel
        );
        
        return {
          ...product.toObject(),
          lowStockCount: lowStockVariants.length,
          totalStock: product.variants.reduce((sum, v) => sum + v.stock, 0)
        };
      });

      res.json({
        products: productsWithLowStock,
        pagination: {
          page: Number(page),
          limit: Number(limit),
          total,
          pages: Math.ceil(total / Number(limit))
        }
      });

    } catch (error: any) {
      logger.error('Get products failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Get single product
router.get(
  '/:id',
  requireAuth,
  [param('id').isMongoId()],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const product = await Product.findOne({
        _id: req.params.id,
        tenantId: req.tenantId
      }).populate('supplierId', 'name code email phone');

      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }

      res.json(product);

    } catch (error: any) {
      logger.error('Get product failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Create product
router.post(
  '/',
  requireAuth,
  requirePermission('canEditProducts'),
  [
    body('name').notEmpty().trim(),
    body('category').notEmpty().trim(),
    body('variants').isArray({ min: 1 }),
    body('variants.*.sku').notEmpty().trim(),
    body('variants.*.attributes').isObject(),
    body('variants.*.price').isFloat({ min: 0 }),
    body('variants.*.cost').isFloat({ min: 0 }),
    body('variants.*.stock').isInt({ min: 0 })
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const productData = {
        ...req.body,
        tenantId: req.tenantId
      };

      // Check for duplicate SKUs
      const skus = productData.variants.map((v: any) => v.sku);
      const duplicate = await Product.findOne({
        tenantId: req.tenantId,
        'variants.sku': { $in: skus }
      });

      if (duplicate) {
        return res.status(400).json({
          error: 'One or more SKUs already exist for this tenant'
        });
      }

      const product = new Product(productData);
      await product.save();

      res.status(201).json(product);

    } catch (error: any) {
      if (error.code === 11000) {
        return res.status(400).json({ error: 'Duplicate SKU found' });
      }
      logger.error('Create product failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Update product
router.put(
  '/:id',
  requireAuth,
  requirePermission('canEditProducts'),
  [
    param('id').isMongoId(),
    body('name').optional().notEmpty().trim(),
    body('category').optional().notEmpty().trim(),
    body('variants').optional().isArray({ min: 1 })
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const product = await Product.findOne({
        _id: req.params.id,
        tenantId: req.tenantId
      });

      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }

      // Check for SKU conflicts if variants are being updated
      if (req.body.variants) {
        const skus = req.body.variants.map((v: any) => v.sku);
        const duplicate = await Product.findOne({
          tenantId: req.tenantId,
          _id: { $ne: req.params.id },
          'variants.sku': { $in: skus }
        });

        if (duplicate) {
          return res.status(400).json({
            error: 'One or more SKUs already exist for another product'
          });
        }
      }

      Object.assign(product, req.body);
      await product.save();

      res.json(product);

    } catch (error: any) {
      if (error.code === 11000) {
        return res.status(400).json({ error: 'Duplicate SKU found' });
      }
      logger.error('Update product failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Delete product (soft delete)
router.delete(
  '/:id',
  requireAuth,
  requirePermission('canEditProducts'),
  [param('id').isMongoId()],
  async (req, res) => {
    try {
      const product = await Product.findOne({
        _id: req.params.id,
        tenantId: req.tenantId
      });

      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }

      // Soft delete
      product.isActive = false;
      product.variants.forEach(variant => {
        variant.isActive = false;
      });

      await product.save();

      res.json({ message: 'Product deleted successfully' });

    } catch (error: any) {
      logger.error('Delete product failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Update stock for variant
router.post(
  '/:productId/variants/:sku/stock',
  requireAuth,
  requirePermission('canEditProducts'),
  [
    param('productId').isMongoId(),
    param('sku').notEmpty().trim(),
    body('quantity').isInt(),
    body('type').isIn(['adjustment', 'purchase', 'return']),
    body('notes').optional().isString(),
    body('cost').optional().isFloat({ min: 0 })
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { productId, sku } = req.params;
      const { quantity, type, notes, cost } = req.body;

      const result = await StockService.updateStock({
        tenantId: req.tenantId!,
        productId,
        variantSku: sku,
        quantity,
        type,
        referenceType: 'stock_adjustment',
        userId: req.userId!,
        notes,
        cost
      });

      if (!result.success) {
        return res.status(400).json({ error: result.message });
      }

      res.json({
        message: 'Stock updated successfully',
        newStock: result.newStock
      });

    } catch (error: any) {
      logger.error('Update stock failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Get stock history for variant
router.get(
  '/:productId/variants/:sku/history',
  requireAuth,
  [
    param('productId').isMongoId(),
    param('sku').notEmpty().trim(),
    query('startDate').optional().isISO8601(),
    query('endDate').optional().isISO8601(),
    query('page').optional().isInt({ min: 1 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { productId, sku } = req.params;
      const {
        startDate,
        endDate,
        page = 1,
        limit = 50
      } = req.query;

      const start = startDate ? new Date(startDate as string) : undefined;
      const end = endDate ? new Date(endDate as string) : undefined;

      const history = await StockService.getStockHistory(
        req.tenantId!,
        productId,
        sku,
        start,
        end,
        Number(page),
        Number(limit)
      );

      res.json(history);

    } catch (error: any) {
      logger.error('Get stock history failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Bulk update stock
router.post(
  '/bulk-stock-update',
  requireAuth,
  requirePermission('canEditProducts'),
  [
    body('updates').isArray({ min: 1 }),
    body('updates.*.productId').isMongoId(),
    body('updates.*.variantSku').notEmpty().trim(),
    body('updates.*.quantity').isInt(),
    body('updates.*.type').isIn(['adjustment', 'purchase', 'return']),
    body('notes').optional().isString()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { updates, notes } = req.body;
      const results = [];

      for (const update of updates) {
        const result = await StockService.updateStock({
          tenantId: req.tenantId!,
          productId: update.productId,
          variantSku: update.variantSku,
          quantity: update.quantity,
          type: update.type,
          referenceType: 'stock_adjustment',
          userId: req.userId!,
          notes
        });

        results.push({
          productId: update.productId,
          variantSku: update.variantSku,
          success: result.success,
          newStock: result.newStock,
          message: result.message
        });
      }

      const failed = results.filter(r => !r.success);
      
      if (failed.length > 0) {
        return res.status(207).json({
          message: 'Some updates failed',
          results,
          failedCount: failed.length
        });
      }

      res.json({
        message: 'All stock updates completed successfully',
        results
      });

    } catch (error: any) {
      logger.error('Bulk stock update failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Check stock availability
router.post(
  '/check-stock',
  requireAuth,
  [
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isMongoId(),
    body('items.*.variantSku').notEmpty().trim(),
    body('items.*.quantity').isInt({ min: 1 })
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { items } = req.body;
      const results = [];

      for (const item of items) {
        const stockCheck = await StockService.checkStockAvailability(
          req.tenantId!,
          item.productId,
          item.variantSku,
          item.quantity
        );

        results.push({
          ...item,
          ...stockCheck
        });
      }

      const unavailable = results.filter(r => !r.canFulfill);
      const canFulfillAll = unavailable.length === 0;

      res.json({
        canFulfillAll,
        results,
        unavailableCount: unavailable.length,
        unavailableItems: unavailable.map(item => ({
          productId: item.productId,
          variantSku: item.variantSku,
          required: item.quantity,
          available: item.available
        }))
      });

    } catch (error: any) {
      logger.error('Check stock failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

export default router;