// backend/src/routes/dashboard.ts
import { Router } from 'express';
import { query, validationResult } from 'express-validator';
import { AnalyticsService } from '../services/analyticsService';
import { requireAuth } from '../middleware/auth';
import logger from '../utils/logger';

const router = Router();

// Get dashboard data
router.get(
  '/',
  requireAuth,
  async (req, res) => {
    try {
      const dashboardData = await AnalyticsService.getDashboardData(req.tenantId!);
      res.json(dashboardData);
    } catch (error: any) {
      logger.error('Get dashboard data failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Get inventory summary
router.get(
  '/inventory-summary',
  requireAuth,
  async (req, res) => {
    try {
      const summary = await AnalyticsService.calculateInventoryValue(req.tenantId!);
      res.json(summary);
    } catch (error: any) {
      logger.error('Get inventory summary failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Get low stock items
router.get(
  '/low-stock',
  requireAuth,
  [
    query('limit').optional().isInt({ min: 1, max: 100 }).toInt()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const limit = req.query.limit ? parseInt(req.query.limit as string) : 20;
      const items = await AnalyticsService.getLowStockItems(req.tenantId!, limit);
      
      res.json(items);
    } catch (error: any) {
      logger.error('Get low stock items failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Get top sellers
router.get(
  '/top-sellers',
  requireAuth,
  [
    query('days').optional().isInt({ min: 1, max: 365 }).toInt(),
    query('limit').optional().isInt({ min: 1, max: 50 }).toInt()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const days = req.query.days ? parseInt(req.query.days as string) : 30;
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 10;

      const sinceDate = new Date();
      sinceDate.setDate(sinceDate.getDate() - days);

      const topSellers = await AnalyticsService.getTopSellers(
        req.tenantId!,
        sinceDate
      );

      res.json(topSellers.slice(0, limit));
    } catch (error: any) {
      logger.error('Get top sellers failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Get recent activities
router.get(
  '/recent-activities',
  requireAuth,
  [
    query('limit').optional().isInt({ min: 1, max: 50 }).toInt()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const limit = req.query.limit ? parseInt(req.query.limit as string) : 10;
      const activities = await AnalyticsService.getRecentActivities(
        req.tenantId!,
        limit
      );
      
      res.json(activities);
    } catch (error: any) {
      logger.error('Get recent activities failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Get sales analytics
router.get(
  '/sales-analytics',
  requireAuth,
  [
    query('startDate').isISO8601(),
    query('endDate').isISO8601()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const startDate = new Date(req.query.startDate as string);
      const endDate = new Date(req.query.endDate as string);

      const analytics = await AnalyticsService.getOrderStatistics(
        req.tenantId!,
        startDate,
        endDate
      );

      res.json(analytics);
    } catch (error: any) {
      logger.error('Get sales analytics failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Get performance metrics
router.get(
  '/performance-metrics',
  requireAuth,
  [
    query('startDate').isISO8601(),
    query('endDate').isISO8601()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const startDate = new Date(req.query.startDate as string);
      const endDate = new Date(req.query.endDate as string);

      const metrics = await AnalyticsService.getPerformanceMetrics(
        req.tenantId!,
        startDate,
        endDate
      );

      res.json(metrics);
    } catch (error: any) {
      logger.error('Get performance metrics failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Get purchase order statistics
router.get(
  '/po-statistics',
  requireAuth,
  async (req, res) => {
    try {
      const stats = await AnalyticsService.getPurchaseOrderStatistics(
        req.tenantId!
      );
      
      res.json(stats);
    } catch (error: any) {
      logger.error('Get PO statistics failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

export default router;