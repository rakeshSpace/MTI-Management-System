// backend/src/config/database.ts
import mongoose from 'mongoose';
import { createClient, RedisClientType } from 'redis';
import { Tenant } from '../models/Tenant';
import logger from '../utils/logger';

class DatabaseManager {
  private static instance: DatabaseManager;
  private connections: Map<string, mongoose.Connection> = new Map();
  private redisClient: RedisClientType | null = null;
  private defaultConnection: mongoose.Connection | null = null;

  private constructor() {}

  static getInstance(): DatabaseManager {
    if (!DatabaseManager.instance) {
      DatabaseManager.instance = new DatabaseManager();
    }
    return DatabaseManager.instance;
  }

  async connectDefault(): Promise<void> {
    if (this.defaultConnection?.readyState === 1) return;

    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/inventory_saas';
    const options = {
      maxPoolSize: parseInt(process.env.MONGO_MAX_POOL_SIZE || '10'),
      minPoolSize: parseInt(process.env.MONGO_MIN_POOL_SIZE || '2'),
      socketTimeoutMS: 30000,
      connectTimeoutMS: 10000,
      serverSelectionTimeoutMS: 5000,
    };

    try {
      await mongoose.connect(uri, options);
      this.defaultConnection = mongoose.connection;
      logger.info('Connected to default database');
      
      // Setup connection events
      this.defaultConnection.on('error', (err) => {
        logger.error('Default database connection error:', err);
      });
      
      this.defaultConnection.on('disconnected', () => {
        logger.warn('Default database disconnected');
      });
      
    } catch (error) {
      logger.error('Failed to connect to default database:', error);
      throw error;
    }
  }

  async connectRedis(): Promise<RedisClientType> {
    if (this.redisClient?.isOpen) {
      return this.redisClient;
    }

    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    this.redisClient = createClient({
      url: redisUrl,
      password: process.env.REDIS_PASSWORD || undefined,
    });

    this.redisClient.on('error', (err) => {
      logger.error('Redis connection error:', err);
    });

    this.redisClient.on('connect', () => {
      logger.info('Connected to Redis');
    });

    await this.redisClient.connect();
    return this.redisClient;
  }

  async getRedisClient(): Promise<RedisClientType> {
    if (!this.redisClient) {
      await this.connectRedis();
    }
    return this.redisClient!;
  }

  async getTenantConnection(tenantId: string): Promise<mongoose.Connection> {
    // Check if connection already exists
    if (this.connections.has(tenantId)) {
      const conn = this.connections.get(tenantId)!;
      if (conn.readyState === 1) return conn;
      this.connections.delete(tenantId);
    }

    // Get tenant info from default database
    await this.connectDefault();
    const tenant = await Tenant.findById(tenantId);
    
    if (!tenant) {
      throw new Error('Tenant not found');
    }

    // Create new connection for tenant
    const dbName = `inventory_${tenant.slug}`;
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/inventory_saas';
    const tenantUri = uri.replace(/inventory_saas$/, dbName);
    
    const connection = mongoose.createConnection(tenantUri, {
      maxPoolSize: parseInt(process.env.MONGO_MAX_POOL_SIZE || '10'),
      minPoolSize: parseInt(process.env.MONGO_MIN_POOL_SIZE || '2'),
      socketTimeoutMS: 30000,
      connectTimeoutMS: 10000,
    });

    // Store connection
    this.connections.set(tenantId, connection);

    // Handle connection events
    connection.on('error', (err) => {
      logger.error(`Tenant ${tenantId} database error:`, err);
      this.connections.delete(tenantId);
    });

    connection.on('disconnected', () => {
      logger.warn(`Tenant ${tenantId} database disconnected`);
      this.connections.delete(tenantId);
    });

    connection.on('connected', () => {
      logger.info(`Connected to tenant database: ${dbName}`);
    });

    return connection;
  }

  async getTenantModel<T extends mongoose.Document>(
    tenantId: string,
    modelName: string,
    schema: mongoose.Schema
  ): Promise<mongoose.Model<T>> {
    const connection = await this.getTenantConnection(tenantId);
    
    if (connection.models[modelName]) {
      return connection.models[modelName] as mongoose.Model<T>;
    }
    
    return connection.model<T>(modelName, schema);
  }

  async disconnectAll(): Promise<void> {
    for (const [tenantId, connection] of this.connections) {
      await connection.close();
    }
    this.connections.clear();
    
    if (this.defaultConnection) {
      await this.defaultConnection.close();
      this.defaultConnection = null;
    }
    
    if (this.redisClient?.isOpen) {
      await this.redisClient.quit();
      this.redisClient = null;
    }
  }

  async clearTenantCache(tenantId: string): Promise<void> {
    const redis = await this.getRedisClient();
    const pattern = `tenant:${tenantId}:*`;
    const keys = await redis.keys(pattern);
    
    if (keys.length > 0) {
      await redis.del(keys);
    }
  }
}

export const databaseManager = DatabaseManager.getInstance();
export default databaseManager;