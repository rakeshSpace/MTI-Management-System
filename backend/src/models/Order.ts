// backend/src/models/Order.ts
import mongoose from 'mongoose';

interface IOrderItem {
  productId: mongoose.Types.ObjectId;
  variantSku: string;
  productName: string;
  variantAttributes: mongoose.Types.Map<string>;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  discount: number;
  totalPrice: number;
  totalTax: number;
  notes?: string;
}

interface IOrderShipping {
  method: string;
  cost: number;
  trackingNumber?: string;
  carrier?: string;
  address: {
    street: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
  };
}

interface IOrderPayment {
  method: 'cash' | 'card' | 'bank_transfer' | 'check' | 'credit';
  status: 'pending' | 'partial' | 'paid' | 'failed' | 'refunded';
  amount: number;
  transactionId?: string;
  paidAt?: Date;
  notes?: string;
}

export interface IOrder extends mongoose.Document {
  tenantId: mongoose.Types.ObjectId;
  orderNumber: string;
  customer: {
    id?: mongoose.Types.ObjectId;
    name: string;
    email?: string;
    phone?: string;
    taxId?: string;
  };
  items: IOrderItem[];
  status: 'draft' | 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
  subTotal: number;
  taxTotal: number;
  discountTotal: number;
  shippingTotal: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  currency: string;
  shipping: IOrderShipping;
  payments: IOrderPayment[];
  notes?: string;
  internalNotes?: string;
  tags: string[];
  source: 'web' | 'pos' | 'manual' | 'api';
  createdBy: mongoose.Types.ObjectId;
  assignedTo?: mongoose.Types.ObjectId;
  estimatedDelivery?: Date;
  actualDelivery?: Date;
  cancelledAt?: Date;
  cancelledBy?: mongoose.Types.ObjectId;
  cancellationReason?: string;
  createdAt: Date;
  updatedAt: Date;
  
  // Virtuals
  isPaid: boolean;
  isFullyShipped: boolean;
  itemCount: number;
}

const orderItemSchema = new mongoose.Schema({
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
  unitPrice: { 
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
  discount: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  totalPrice: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  totalTax: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  notes: String
}, { _id: false });

const shippingSchema = new mongoose.Schema({
  method: { 
    type: String, 
    required: true 
  },
  cost: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  trackingNumber: String,
  carrier: String,
  address: {
    street: String,
    city: String,
    state: String,
    country: { type: String, default: 'US' },
    postalCode: String
  }
}, { _id: false });

const paymentSchema = new mongoose.Schema({
  method: { 
    type: String, 
    enum: ['cash', 'card', 'bank_transfer', 'check', 'credit'], 
    required: true 
  },
  status: { 
    type: String, 
    enum: ['pending', 'partial', 'paid', 'failed', 'refunded'], 
    default: 'pending' 
  },
  amount: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  transactionId: String,
  paidAt: Date,
  notes: String
}, { _id: false });

const orderSchema = new mongoose.Schema({
  tenantId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Tenant', 
    required: true 
  },
  orderNumber: { 
    type: String, 
    required: true, 
    unique: true 
  },
  customer: {
    id: { 
      type: mongoose.Schema.Types.ObjectId, 
      ref: 'Customer' 
    },
    name: { 
      type: String, 
      required: true 
    },
    email: String,
    phone: String,
    taxId: String
  },
  items: [orderItemSchema],
  status: { 
    type: String, 
    enum: ['draft', 'pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'],
    default: 'draft' 
  },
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
  discountTotal: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  shippingTotal: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  totalAmount: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  amountPaid: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  balanceDue: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  currency: { 
    type: String, 
    default: 'USD', 
    uppercase: true 
  },
  shipping: shippingSchema,
  payments: [paymentSchema],
  notes: String,
  internalNotes: String,
  tags: [{ 
    type: String, 
    lowercase: true 
  }],
  source: { 
    type: String, 
    enum: ['web', 'pos', 'manual', 'api'], 
    default: 'manual' 
  },
  createdBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true 
  },
  assignedTo: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  },
  estimatedDelivery: Date,
  actualDelivery: Date,
  cancelledAt: Date,
  cancelledBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  },
  cancellationReason: String
}, { 
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes
orderSchema.index({ tenantId: 1, orderNumber: 1 }, { unique: true });
orderSchema.index({ tenantId: 1, 'customer.email': 1 });
orderSchema.index({ tenantId: 1, 'customer.name': 1 });
orderSchema.index({ tenantId: 1, status: 1 });
orderSchema.index({ tenantId: 1, createdAt: -1 });
orderSchema.index({ tenantId: 1, totalAmount: -1 });
orderSchema.index({ tenantId: 1, 'payments.status': 1 });
orderSchema.index({ tenantId: 1, tags: 1 });
orderSchema.index({ tenantId: 1, createdBy: 1 });
orderSchema.index({ tenantId: 1, assignedTo: 1 });
orderSchema.index({ 
  tenantId: 1, 
  createdAt: 1, 
  totalAmount: 1 
});

// Auto-generate order number
orderSchema.pre('save', async function(next) {
  const order = this as IOrder;
  
  if (!order.isNew) return next();
  
  try {
    const count = await mongoose.model('Order').countDocuments({ 
      tenantId: order.tenantId 
    });
    
    const date = new Date();
    const year = date.getFullYear().toString().slice(-2);
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const sequence = (count + 1).toString().padStart(5, '0');
    
    order.orderNumber = `ORD-${year}${month}-${sequence}`;
    next();
  } catch (error: any) {
    next(error);
  }
});

// Calculate totals before saving
orderSchema.pre('save', function(next) {
  const order = this as IOrder;
  
  if (order.isModified('items')) {
    order.subTotal = order.items.reduce((sum, item) => 
      sum + (item.quantity * item.unitPrice), 0);
    
    order.taxTotal = order.items.reduce((sum, item) => 
      sum + (item.totalTax || 0), 0);
    
    order.discountTotal = order.items.reduce((sum, item) => 
      sum + (item.discount || 0), 0);
    
    order.shippingTotal = order.shipping?.cost || 0;
    
    order.totalAmount = order.subTotal + 
                       order.taxTotal + 
                       order.shippingTotal - 
                       order.discountTotal;
    
    order.balanceDue = order.totalAmount - order.amountPaid;
  }
  
  next();
});

// Virtuals
orderSchema.virtual('isPaid').get(function(this: IOrder) {
  return this.amountPaid >= this.totalAmount;
});

orderSchema.virtual('isFullyShipped').get(function(this: IOrder) {
  return this.status === 'shipped' || this.status === 'delivered';
});

orderSchema.virtual('itemCount').get(function(this: IOrder) {
  return this.items.reduce((sum, item) => sum + item.quantity, 0);
});

// Method to add payment
orderSchema.methods.addPayment = function(
  method: string,
  amount: number,
  transactionId?: string,
  notes?: string
): void {
  const order = this as IOrder;
  
  order.payments.push({
    method,
    status: 'paid',
    amount,
    transactionId,
    paidAt: new Date(),
    notes
  });
  
  order.amountPaid += amount;
  order.balanceDue = order.totalAmount - order.amountPaid;
  
  if (order.amountPaid >= order.totalAmount) {
    // All payments are now complete
    order.payments.forEach(p => {
      if (p.status === 'pending') p.status = 'paid';
    });
  }
};

// Method to cancel order
orderSchema.methods.cancel = function(
  userId: mongoose.Types.ObjectId,
  reason?: string
): void {
  const order = this as IOrder;
  
  order.status = 'cancelled';
  order.cancelledAt = new Date();
  order.cancelledBy = userId;
  order.cancellationReason = reason;
  
  // Refund payments if any
  if (order.amountPaid > 0) {
    order.payments.forEach(payment => {
      if (payment.status === 'paid') {
        payment.status = 'refunded';
      }
    });
    order.amountPaid = 0;
    order.balanceDue = order.totalAmount;
  }
};

export const Order = mongoose.model<IOrder>('Order', orderSchema);