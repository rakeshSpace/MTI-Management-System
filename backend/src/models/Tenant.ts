// backend/src/models/Tenant.ts
import mongoose from 'mongoose';

export interface ITenant extends mongoose.Document {
  name: string;
  slug: string;
  email: string;
  phone?: string;
  address?: string;
  plan: 'free' | 'basic' | 'pro' | 'enterprise';
  isActive: boolean;
  settings: {
    currency: string;
    timezone: string;
    dateFormat: string;
    lowStockThreshold: number;
    autoReorder: boolean;
    taxRate: number;
    enableBarcode: boolean;
    enableSerialTracking: boolean;
  };
  subscription: {
    status: 'active' | 'canceled' | 'past_due' | 'unpaid';
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    cancelAtPeriodEnd: boolean;
  };
  limits: {
    maxUsers: number;
    maxProducts: number;
    maxStorageMB: number;
    maxApiCallsPerMonth: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const tenantSchema = new mongoose.Schema({
  name: { 
    type: String, 
    required: true, 
    trim: true 
  },
  slug: { 
    type: String, 
    required: true, 
    unique: true, 
    lowercase: true,
    match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ 
  },
  email: { 
    type: String, 
    required: true, 
    unique: true, 
    lowercase: true 
  },
  phone: String,
  address: String,
  plan: { 
    type: String, 
    enum: ['free', 'basic', 'pro', 'enterprise'], 
    default: 'free' 
  },
  isActive: { 
    type: Boolean, 
    default: true 
  },
  settings: {
    currency: { 
      type: String, 
      default: 'USD', 
      uppercase: true 
    },
    timezone: { 
      type: String, 
      default: 'UTC' 
    },
    dateFormat: { 
      type: String, 
      default: 'MM/DD/YYYY' 
    },
    lowStockThreshold: { 
      type: Number, 
      default: 5, 
      min: 1 
    },
    autoReorder: { 
      type: Boolean, 
      default: false 
    },
    taxRate: { 
      type: Number, 
      default: 0, 
      min: 0, 
      max: 100 
    },
    enableBarcode: { 
      type: Boolean, 
      default: false 
    },
    enableSerialTracking: { 
      type: Boolean, 
      default: false 
    }
  },
  subscription: {
    status: { 
      type: String, 
      enum: ['active', 'canceled', 'past_due', 'unpaid'], 
      default: 'active' 
    },
    currentPeriodStart: Date,
    currentPeriodEnd: Date,
    cancelAtPeriodEnd: { 
      type: Boolean, 
      default: false 
    }
  },
  limits: {
    maxUsers: { 
      type: Number, 
      default: 3 
    },
    maxProducts: { 
      type: Number, 
      default: 1000 
    },
    maxStorageMB: { 
      type: Number, 
      default: 100 
    },
    maxApiCallsPerMonth: { 
      type: Number, 
      default: 10000 
    }
  }
}, { 
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes
tenantSchema.index({ slug: 1 }, { unique: true });
tenantSchema.index({ email: 1 }, { unique: true });
tenantSchema.index({ isActive: 1 });
tenantSchema.index({ 'subscription.status': 1 });

// Virtual for active user count
tenantSchema.virtual('activeUsers', {
  ref: 'User',
  localField: '_id',
  foreignField: 'tenantId',
  count: true,
  match: { isActive: true }
});

// Virtual for product count
tenantSchema.virtual('productCount', {
  ref: 'Product',
  localField: '_id',
  foreignField: 'tenantId',
  count: true
});

export const Tenant = mongoose.model<ITenant>('Tenant', tenantSchema);