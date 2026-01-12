// backend/src/models/PurchaseOrder.ts
import mongoose from 'mongoose';

interface IPurchaseOrderItem {
  productId: mongoose.Types.ObjectId;
  variantSku: string;
  productName: string;
  variantAttributes: mongoose.Types.Map<string>;
  quantity: number;
  unitCost: number;
  taxRate: number;
  totalCost: number;
  totalTax: number;
  receivedQuantity: number;
  rejectedQuantity: number;
  notes?: string;
}

export interface IPurchaseOrder extends mongoose.Document {
  tenantId: mongoose.Types.ObjectId;
  poNumber: string;
  supplierId: mongoose.Types.ObjectId;
  status: 'draft' | 'sent' | 'confirmed' | 'partial' | 'received' | 'cancelled' | 'closed';
  items: IPurchaseOrderItem[];
  subTotal: number;
  taxTotal: number;
  shippingCost: number;
  totalCost: number;
  currency: string;
  paymentTerms: {
    netDays: number;
    discountDays?: number;
    discountPercentage?: number;
  };
  shippingMethod: string;
  shippingAddress?: {
    street: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
  };
  expectedDelivery?: Date;
  actualDelivery?: Date;
  notes?: string;
  internalNotes?: string;
  tags: string[];
  createdBy: mongoose.Types.ObjectId;
  approvedBy?: mongoose.Types.ObjectId;
  approvedAt?: Date;
  receivedBy?: mongoose.Types.ObjectId;
  receivedAt?: Date;
  cancelledBy?: mongoose.Types.ObjectId;
  cancelledAt?: Date;
  cancellationReason?: string;
  createdAt: Date;
  updatedAt: Date;
  
  // Virtuals
  pendingQuantity: number;
  receivedValue: number;
  isOverdue: boolean;
}

const purchaseOrderItemSchema = new mongoose.Schema({
  productId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Product', 
    required: true 
  },
  variantSku: { 
    type: String, 
    required: true 
  },
  productName: { 
    type: String, 
    required: true 
  },
  variantAttributes: { 
    type: Map, 
    of: String 
  },
  quantity: { 
    type: Number, 
    required: true, 
    min: 1 
  },
  unitCost: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  taxRate: { 
    type: Number, 
    default: 0, 
    min: 0, 
    max: 100 
  },
  totalCost: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  totalTax: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  receivedQuantity: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  rejectedQuantity: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  notes: String
}, { _id: false });

const purchaseOrderSchema = new mongoose.Schema({
  tenantId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Tenant', 
    required: true 
  },
  poNumber: { 
    type: String, 
    required: true, 
    unique: true 
  },
  supplierId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Supplier', 
    required: true 
  },
  status: { 
    type: String, 
    enum: ['draft', 'sent', 'confirmed', 'partial', 'received', 'cancelled', 'closed'],
    default: 'draft' 
  },
  items: [purchaseOrderItemSchema],
  subTotal: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  taxTotal: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  shippingCost: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  totalCost: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  currency: { 
    type: String, 
    default: 'USD', 
    uppercase: true 
  },
  paymentTerms: {
    netDays: { type: Number, default: 30, min: 0 },
    discountDays: { type: Number, min: 0 },
    discountPercentage: { type: Number, min: 0, max: 100 }
  },
  shippingMethod: String,
  shippingAddress: {
    street: String,
    city: String,
    state: String,
    country: { type: String, default: 'US' },
    postalCode: String
  },
  expectedDelivery: Date,
  actualDelivery: Date,
  notes: String,
  internalNotes: String,
  tags: [{ 
    type: String, 
    lowercase: true 
  }],
  createdBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true 
  },
  approvedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  },
  approvedAt: Date,
  receivedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  },
  receivedAt: Date,
  cancelledBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  },
  cancelledAt: Date,
  cancellationReason: String
}, { 
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes
purchaseOrderSchema.index({ tenantId: 1, poNumber: 1 }, { unique: true });
purchaseOrderSchema.index({ tenantId: 1, supplierId: 1 });
purchaseOrderSchema.index({ tenantId: 1, status: 1 });
purchaseOrderSchema.index({ tenantId: 1, createdAt: -1 });
purchaseOrderSchema.index({ tenantId: 1, expectedDelivery: 1 });
purchaseOrderSchema.index({ tenantId: 1, 'items.productId': 1 });
purchaseOrderSchema.index({ tenantId: 1, 'items.variantSku': 1 });
purchaseOrderSchema.index({ tenantId: 1, tags: 1 });
purchaseOrderSchema.index({ 
  tenantId: 1, 
  status: 1, 
  expectedDelivery: 1 
});

// Auto-generate PO number
purchaseOrderSchema.pre('save', async function(next) {
  const po = this as IPurchaseOrder;
  
  if (!po.isNew) return next();
  
  try {
    const count = await mongoose.model('PurchaseOrder').countDocuments({ 
      tenantId: po.tenantId 
    });
    
    const date = new Date();
    const year = date.getFullYear().toString().slice(-2);
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const sequence = (count + 1).toString().padStart(5, '0');
    
    po.poNumber = `PO-${year}${month}-${sequence}`;
    next();
  } catch (error: any) {
    next(error);
  }
});

// Calculate totals before saving
purchaseOrderSchema.pre('save', function(next) {
  const po = this as IPurchaseOrder;
  
  if (po.isModified('items')) {
    po.subTotal = po.items.reduce((sum, item) => 
      sum + (item.quantity * item.unitCost), 0);
    
    po.taxTotal = po.items.reduce((sum, item) => 
      sum + (item.totalTax || 0), 0);
    
    po.totalCost = po.subTotal + po.taxTotal + po.shippingCost;
  }
  
  next();
});

// Virtuals
purchaseOrderSchema.virtual('pendingQuantity').get(function(this: IPurchaseOrder) {
  return this.items.reduce((sum, item) => 
    sum + (item.quantity - item.receivedQuantity - item.rejectedQuantity), 0);
});

purchaseOrderSchema.virtual('receivedValue').get(function(this: IPurchaseOrder) {
  return this.items.reduce((sum, item) => 
    sum + (item.receivedQuantity * item.unitCost), 0);
});

purchaseOrderSchema.virtual('isOverdue').get(function(this: IPurchaseOrder) {
  if (!this.expectedDelivery || this.status === 'received' || this.status === 'cancelled') {
    return false;
  }
  return new Date() > this.expectedDelivery;
});

// Method to receive items
purchaseOrderSchema.methods.receiveItems = function(
  items: Array<{ variantSku: string; quantity: number; rejected?: number }>,
  userId: mongoose.Types.ObjectId
): { success: boolean; message?: string } {
  const po = this as IPurchaseOrder;
  
  if (po.status === 'cancelled' || po.status === 'closed') {
    return { success: false, message: 'PO is cancelled or closed' };
  }
  
  let allItemsReceived = true;
  
  items.forEach(receivedItem => {
    const poItem = po.items.find(item => item.variantSku === receivedItem.variantSku);
    if (!poItem) return;
    
    const receivedQty = Math.min(
      receivedItem.quantity,
      poItem.quantity - poItem.receivedQuantity - poItem.rejectedQuantity
    );
    
    poItem.receivedQuantity += receivedQty;
    poItem.rejectedQuantity += receivedItem.rejected || 0;
    
    if (poItem.receivedQuantity + poItem.rejectedQuantity < poItem.quantity) {
      allItemsReceived = false;
    }
  });
  
  po.receivedBy = userId;
  po.receivedAt = new Date();
  
  if (allItemsReceived) {
    po.status = 'received';
    po.actualDelivery = new Date();
  } else if (this.pendingQuantity > 0) {
    po.status = 'partial';
  }
  
  return { success: true };
};

// Method to cancel purchase order
purchaseOrderSchema.methods.cancel = function(
  userId: mongoose.Types.ObjectId,
  reason?: string
): void {
  const po = this as IPurchaseOrder;
  
  if (po.status === 'received' || po.status === 'closed') {
    throw new Error('Cannot cancel a received or closed PO');
  }
  
  po.status = 'cancelled';
  po.cancelledBy = userId;
  po.cancelledAt = new Date();
  po.cancellationReason = reason;
};

export const PurchaseOrder = mongoose.model<IPurchaseOrder>('PurchaseOrder', purchaseOrderSchema);