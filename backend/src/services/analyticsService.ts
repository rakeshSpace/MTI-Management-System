// backend/src/services/analyticsService.ts
import mongoose from 'mongoose';
import { Product } from '../models/Product';
import { Order } from '../models/Order';
import { StockMovement } from '../models/StockMovement';
import { PurchaseOrder } from '../models/PurchaseOrder';
import { Supplier } from '../models/Supplier';
import { databaseManager } from '../config/database';
import logger from '../utils/logger';

export class AnalyticsService {
  static async getDashboardData(tenantId: string): Promise<any> {
    const redis = await databaseManager.getRedisClient();
    const cacheKey = `dashboard:${tenantId}`;
    
    // Try to get from cache first
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (error) {
      logger.warn('Redis cache read failed, falling back to DB:', error);
    }

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [
      inventoryValue,
      lowStockItems,
      topSellers,
      stockMovements,
      orderStats,
      poStats,
      recentActivities
    ] = await Promise.all([
      this.calculateInventoryValue(tenantId),
      this.getLowStockItems(tenantId),
      this.getTopSellers(tenantId, thirtyDaysAgo),
      this.getStockMovements(tenantId, sevenDaysAgo),
      this.getOrderStatistics(tenantId, thirtyDaysAgo),
      this.getPurchaseOrderStatistics(tenantId),
      this.getRecentActivities(tenantId)
    ]);

    const dashboardData = {
      inventoryValue,
      lowStockItems,
      topSellers,
      stockMovements,
      orderStats,
      poStats,
      recentActivities,
      lastUpdated: new Date()
    };

    // Cache for 30 seconds
    try {
      await redis.set(cacheKey, JSON.stringify(dashboardData), {
        EX: 30 // 30 seconds TTL
      });
    } catch (error) {
      logger.warn('Redis cache write failed:', error);
    }

    return dashboardData;
  }

  private static async calculateInventoryValue(tenantId: string): Promise<{
    totalValue: number;
    totalCost: number;
    itemCount: number;
    lowStockValue: number;
    byCategory: Record<string, number>;
  }> {
    const products = await Product.aggregate([
      {
        $match: {
          tenantId: new mongoose.Types.ObjectId(tenantId),
          isActive: true
        }
      },
      { $unwind: '$variants' },
      {
        $match: {
          'variants.isActive': true
        }
      },
      {
        $group: {
          _id: '$category',
          totalValue: {
            $sum: { $multiply: ['$variants.stock', '$variants.price'] }
          },
          totalCost: {
            $sum: { $multiply: ['$variants.stock', '$variants.cost'] }
          },
          itemCount: { $sum: '$variants.stock' },
          lowStockValue: {
            $sum: {
              $cond: [
                { $lte: ['$variants.stock', '$variants.reorderLevel'] },
                { $multiply: ['$variants.stock', '$variants.price'] },
                0
              ]
            }
          }
        }
      }
    ]);

    const totals = products.reduce(
      (acc, curr) => ({
        totalValue: acc.totalValue + curr.totalValue,
        totalCost: acc.totalCost + curr.totalCost,
        itemCount: acc.itemCount + curr.itemCount,
        lowStockValue: acc.lowStockValue + curr.lowStockValue
      }),
      { totalValue: 0, totalCost: 0, itemCount: 0, lowStockValue: 0 }
    );

    const byCategory: Record<string, number> = {};
    products.forEach(item => {
      byCategory[item._id] = item.totalValue;
    });

    return {
      ...totals,
      byCategory
    };
  }

  private static async getLowStockItems(
    tenantId: string,
    limit: number = 20
  ): Promise<any[]> {
    // Get products with low stock considering pending POs
    const lowStockItems = await Product.aggregate([
      {
        $match: {
          tenantId: new mongoose.Types.ObjectId(tenantId),
          isActive: true
        }
      },
      { $unwind: '$variants' },
      {
        $match: {
          'variants.isActive': true,
          $expr: {
            $lte: ['$variants.stock', '$variants.reorderLevel']
          }
        }
      },
      {
        $lookup: {
          from: 'purchaseorders',
          let: {
            productId: '$_id',
            variantSku: '$variants.sku'
          },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$tenantId', new mongoose.Types.ObjectId(tenantId)] },
                    { $in: ['$status', ['confirmed', 'partial']] },
                    {
                      $in: [
                        '$$productId',
                        '$items.productId'
                      ]
                    },
                    {
                      $in: [
                        '$$variantSku',
                        '$items.variantSku'
                      ]
                    }
                  ]
                }
              }
            },
            { $unwind: '$items' },
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$items.productId', '$$productId'] },
                    { $eq: ['$items.variantSku', '$$variantSku'] }
                  ]
                }
              }
            },
            {
              $group: {
                _id: null,
                pendingQuantity: {
                  $sum: {
                    $subtract: [
                      '$items.quantity',
                      { $add: ['$items.receivedQuantity', '$items.rejectedQuantity'] }
                    ]
                  }
                }
              }
            }
          ],
          as: 'pendingPOs'
        }
      },
      {
        $addFields: {
          pendingQuantity: { $ifNull: [{ $arrayElemAt: ['$pendingPOs.pendingQuantity', 0] }, 0] },
          effectiveStock: {
            $add: [
              '$variants.stock',
              { $ifNull: [{ $arrayElemAt: ['$pendingPOs.pendingQuantity', 0] }, 0] }
            ]
          }
        }
      },
      {
        $match: {
          $expr: {
            $lte: ['$effectiveStock', '$variants.reorderLevel']
          }
        }
      },
      {
        $project: {
          productId: '$_id',
          productName: '$name',
          variantSku: '$variants.sku',
          variantAttributes: '$variants.attributes',
          currentStock: '$variants.stock',
          reorderLevel: '$variants.reorderLevel',
          pendingQuantity: 1,
          effectiveStock: 1,
          cost: '$variants.cost',
          price: '$variants.price'
        }
      },
      { $sort: { effectiveStock: 1 } },
      { $limit: limit }
    ]);

    return lowStockItems;
  }

  private static async getTopSellers(
    tenantId: string,
    sinceDate: Date
  ): Promise<any[]> {
    const topSellers = await Order.aggregate([
      {
        $match: {
          tenantId: new mongoose.Types.ObjectId(tenantId),
          status: { $in: ['processing', 'shipped', 'delivered', 'partial'] },
          createdAt: { $gte: sinceDate }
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
          totalQuantity: { $sum: '$items.quantity' },
          totalRevenue: { $sum: '$items.totalPrice' },
          orderCount: { $sum: 1 }
        }
      },
      { $sort: { totalRevenue: -1 } },
      { $limit: 5 },
      {
        $project: {
          productId: '$_id.productId',
          variantSku: '$_id.variantSku',
          productName: '$_id.productName',
          totalQuantity: 1,
          totalRevenue: 1,
          orderCount: 1,
          averagePrice: { $divide: ['$totalRevenue', '$totalQuantity'] }
        }
      }
    ]);

    return topSellers;
  }

  private static async getStockMovements(
    tenantId: string,
    sinceDate: Date
  ): Promise<any[]> {
    const movements = await StockMovement.aggregate([
      {
        $match: {
          tenantId: new mongoose.Types.ObjectId(tenantId),
          createdAt: { $gte: sinceDate }
        }
      },
      {
        $group: {
          _id: {
            date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            type: '$type'
          },
          totalQuantity: { $sum: '$quantity' }
        }
      },
      {
        $group: {
          _id: '$_id.date',
          movements: {
            $push: {
              type: '$_id.type',
              quantity: '$totalQuantity'
            }
          },
          totalMovements: { $sum: '$totalQuantity' }
        }
      },
      { $sort: { _id: 1 } },
      { $limit: 7 }
    ]);

    return movements;
  }

  private static async getOrderStatistics(
    tenantId: string,
    sinceDate: Date
  ): Promise<{
    totalOrders: number;
    totalRevenue: number;
    averageOrderValue: number;
    ordersByDay: Array<{ date: string; count: number; revenue: number }>;
  }> {
    const [totalStats, dailyStats] = await Promise.all([
      Order.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            status: { $nin: ['cancelled', 'refunded'] },
            createdAt: { $gte: sinceDate }
          }
        },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            totalRevenue: { $sum: '$totalAmount' }
          }
        }
      ]),
      Order.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            status: { $nin: ['cancelled', 'refunded'] },
            createdAt: { $gte: sinceDate }
          }
        },
        {
          $group: {
            _id: {
              $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
            },
            count: { $sum: 1 },
            revenue: { $sum: '$totalAmount' }
          }
        },
        { $sort: { _id: 1 } }
      ])
    ]);

    const totalOrders = totalStats[0]?.totalOrders || 0;
    const totalRevenue = totalStats[0]?.totalRevenue || 0;
    const averageOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    return {
      totalOrders,
      totalRevenue,
      averageOrderValue,
      ordersByDay: dailyStats.map(stat => ({
        date: stat._id,
        count: stat.count,
        revenue: stat.revenue
      }))
    };
  }

  private static async getPurchaseOrderStatistics(
    tenantId: string
  ): Promise<{
    pendingPOs: number;
    totalPendingValue: number;
    overduePOs: number;
    poByStatus: Record<string, number>;
  }> {
    const [statusStats, pendingStats, overdueStats] = await Promise.all([
      // Count by status
      PurchaseOrder.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId)
          }
        },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 }
          }
        }
      ]),
      
      // Pending POs value
      PurchaseOrder.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            status: { $in: ['confirmed', 'partial'] }
          }
        },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            totalValue: { $sum: '$totalCost' }
          }
        }
      ]),
      
      // Overdue POs
      PurchaseOrder.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            status: { $in: ['confirmed', 'partial'] },
            expectedDelivery: { $lt: new Date() }
          }
        },
        {
          $group: {
            _id: null,
            count: { $sum: 1 }
          }
        }
      ])
    ]);

    const poByStatus: Record<string, number> = {};
    statusStats.forEach((stat: any) => {
      poByStatus[stat._id] = stat.count;
    });

    return {
      pendingPOs: pendingStats[0]?.count || 0,
      totalPendingValue: pendingStats[0]?.totalValue || 0,
      overduePOs: overdueStats[0]?.count || 0,
      poByStatus
    };
  }

  private static async getRecentActivities(
    tenantId: string,
    limit: number = 10
  ): Promise<any[]> {
    const [stockMovements, orders, purchaseOrders] = await Promise.all([
      StockMovement.find({ tenantId })
        .populate('productId', 'name')
        .populate('userId', 'name')
        .sort({ createdAt: -1 })
        .limit(limit),
      Order.find({ tenantId })
        .select('orderNumber customer.name status totalAmount createdAt')
        .sort({ createdAt: -1 })
        .limit(limit),
      PurchaseOrder.find({ tenantId })
        .select('poNumber supplierId status totalCost createdAt')
        .populate('supplierId', 'name')
        .sort({ createdAt: -1 })
        .limit(limit)
    ]);

    const activities = [
      ...stockMovements.map(movement => ({
        type: 'stock_movement',
        id: movement._id,
        action: movement.type,
        description: `${movement.type} ${movement.quantity} units of ${(movement.productId as any)?.name}`,
        user: (movement.userId as any)?.name,
        timestamp: movement.createdAt
      })),
      ...orders.map(order => ({
        type: 'order',
        id: order._id,
        action: 'created',
        description: `Order ${order.orderNumber} for ${order.customer.name} - $${order.totalAmount}`,
        status: order.status,
        timestamp: order.createdAt
      })),
      ...purchaseOrders.map(po => ({
        type: 'purchase_order',
        id: po._id,
        action: 'created',
        description: `PO ${po.poNumber} from ${(po.supplierId as any)?.name} - $${po.totalCost}`,
        status: po.status,
        timestamp: po.createdAt
      }))
    ];

    // Sort by timestamp and limit
    return activities
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
      .slice(0, limit);
  }

  static async getPerformanceMetrics(
    tenantId: string,
    startDate: Date,
    endDate: Date
  ): Promise<{
    stockTurnover: number;
    sellThroughRate: number;
    grossMargin: number;
    inventoryAccuracy: number;
  }> {
    // This would typically involve more complex calculations
    // For now, returning placeholder values
    return {
      stockTurnover: 4.2,
      sellThroughRate: 0.75,
      grossMargin: 0.35,
      inventoryAccuracy: 0.98
    };
  }
}