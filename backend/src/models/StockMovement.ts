// backend/src/models/StockMovement.ts
import mongoose from 'mongoose';

export interface IStockMovement extends mongoose.Document {
  tenantId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  variantSku: string;
  type: 'purchase' | 'sale' | 'return' | 'adjustment' | 'transfer' | 'writeoff' | 'production';
  quantity: number;
  previousStock: number;
  newStock: number;
  cost: number;
  price?: number;
  referenceType: 'order' | 'purchase_order' | 'stock_adjustment' | 'transfer' | 'manual';
  referenceId?: mongoose.Types.ObjectId;
  referenceNumber?: string;
  locationFrom?: string;
  locationTo?: string;
  userId: mongoose.Types.ObjectId;
  notes?: string;
  createdAt: Date;
}

const stockMovementSchema = new mongoose.Schema({
  tenantId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Tenant', 
    required: true 
  },
  productId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Product', 
    required: true 
  },
  variantSku: { 
    type: String, 
    required: true 
  },
  type: { 
    type: String, 
    enum: ['purchase', 'sale', 'return', 'adjustment', 'transfer', 'writeoff', 'production'],
    required: true 
  },
  quantity: { 
    type: Number, 
    required: true 
  },
  previousStock: { 
    type: Number, 
    required: true 
  },
  newStock: { 
    type: Number, 
    required: true 
  },
  cost: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  price: { 
    type: Number, 
    min: 0 
  },
  referenceType: { 
    type: String, 
    enum: ['order', 'purchase_order', 'stock_adjustment', 'transfer', 'manual'],
    required: true 
  },
  referenceId: mongoose.Schema.Types.ObjectId,
  referenceNumber: String,
  locationFrom: String,
  locationTo: String,
  userId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true 
  },
  notes: String
}, { 
  timestamps: true 
});

// Indexes for performance
stockMovementSchema.index({ tenantId: 1, createdAt: -1 });
stockMovementSchema.index({ tenantId: 1, productId: 1, variantSku: 1 });
stockMovementSchema.index({ tenantId: 1, type: 1, createdAt: -1 });
stockMovementSchema.index({ tenantId: 1, referenceId: 1 });
stockMovementSchema.index({ tenantId: 1, referenceNumber: 1 });
stockMovementSchema.index({ 
  tenantId: 1, 
  createdAt: 1, 
  productId: 1, 
  variantSku: 1 
});
stockMovementSchema.index({ 
  tenantId: 1, 
  type: 1, 
  productId: 1, 
  createdAt: -1 
});

// Compound index for dashboard queries
stockMovementSchema.index({ 
  tenantId: 1, 
  createdAt: -1, 
  type: 1 
});

export const StockMovement = mongoose.model<IStockMovement>('StockMovement', stockMovementSchema);