// backend/src/models/Supplier.ts
import mongoose from 'mongoose';

interface ISupplierContact {
  name: string;
  email: string;
  phone: string;
  position: string;
  isPrimary: boolean;
}

interface ISupplierPaymentTerms {
  netDays: number;
  discountDays?: number;
  discountPercentage?: number;
}

export interface ISupplier extends mongoose.Document {
  tenantId: mongoose.Types.ObjectId;
  code: string;
  name: string;
  email: string;
  phone: string;
  website?: string;
  taxId?: string;
  currency: string;
  paymentTerms: ISupplierPaymentTerms;
  contacts: ISupplierContact[];
  address: {
    street: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
  };
  shippingAddress?: {
    street: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
  };
  notes?: string;
  rating: number;
  leadTime: number; // in days
  minimumOrder: number;
  isActive: boolean;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const contactSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, lowercase: true },
  phone: { type: String, required: true },
  position: String,
  isPrimary: { type: Boolean, default: false }
}, { _id: false });

const paymentTermsSchema = new mongoose.Schema({
  netDays: { type: Number, default: 30, min: 0 },
  discountDays: { type: Number, min: 0 },
  discountPercentage: { type: Number, min: 0, max: 100 }
}, { _id: false });

const addressSchema = new mongoose.Schema({
  street: { type: String, required: true },
  city: { type: String, required: true },
  state: { type: String, required: true },
  country: { type: String, required: true, default: 'US' },
  postalCode: { type: String, required: true }
}, { _id: false });

const supplierSchema = new mongoose.Schema({
  tenantId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Tenant', 
    required: true 
  },
  code: { 
    type: String, 
    required: true,
    uppercase: true 
  },
  name: { 
    type: String, 
    required: true, 
    trim: true 
  },
  email: { 
    type: String, 
    required: true, 
    lowercase: true 
  },
  phone: { 
    type: String, 
    required: true 
  },
  website: String,
  taxId: String,
  currency: { 
    type: String, 
    default: 'USD', 
    uppercase: true 
  },
  paymentTerms: paymentTermsSchema,
  contacts: [contactSchema],
  address: addressSchema,
  shippingAddress: addressSchema,
  notes: String,
  rating: { 
    type: Number, 
    default: 0, 
    min: 0, 
    max: 5 
  },
  leadTime: { 
    type: Number, 
    default: 7, 
    min: 0 
  },
  minimumOrder: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  isActive: { 
    type: Boolean, 
    default: true 
  },
  tags: [{ 
    type: String, 
    lowercase: true 
  }]
}, { 
  timestamps: true 
});

// Indexes
supplierSchema.index({ tenantId: 1, code: 1 }, { unique: true });
supplierSchema.index({ tenantId: 1, name: 1 });
supplierSchema.index({ tenantId: 1, email: 1 });
supplierSchema.index({ tenantId: 1, isActive: 1 });
supplierSchema.index({ tenantId: 1, tags: 1 });

// Virtual for active purchase orders count
supplierSchema.virtual('activePurchaseOrders', {
  ref: 'PurchaseOrder',
  localField: '_id',
  foreignField: 'supplierId',
  count: true,
  match: { 
    status: { $in: ['DRAFT', 'SENT', 'CONFIRMED', 'PARTIAL'] } 
  }
});

// Virtual for total purchase amount
supplierSchema.virtual('totalPurchases', {
  ref: 'PurchaseOrder',
  localField: '_id',
  foreignField: 'supplierId',
  options: { 
    match: { status: 'RECEIVED' },
    select: 'totalCost'
  }
});

export const Supplier = mongoose.model<ISupplier>('Supplier', supplierSchema);