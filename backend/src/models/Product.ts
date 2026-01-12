// backend/src/models/Product.ts
import mongoose from 'mongoose';

interface IProductVariant {
  sku: string;
  barcode?: string;
  attributes: mongoose.Types.Map<string>;
  price: number;
  cost: number;
  stock: number;
  reservedStock: number;
  reorderLevel: number;
  reorderQuantity: number;
  minStock: number;
  maxStock: number;
  weight?: number;
  dimensions?: {
    length: number;
    width: number;
    height: number;
    unit: 'cm' | 'in';
  };
  images: string[];
  isActive: boolean;
  lastStockUpdate: Date;
}

interface IProductCategory {
  id: string;
  name: string;
  parentId?: string;
}

export interface IProduct extends mongoose.Document {
  tenantId: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  shortDescription?: string;
  category: string;
  subcategory?: string;
  brand?: string;
  supplierId?: mongoose.Types.ObjectId;
  supplierSku?: string;
  variants: IProductVariant[];
  tags: string[];
  attributes: {
    [key: string]: string[];
  };
  taxCategory: 'standard' | 'reduced' | 'zero' | 'exempt';
  unit: string;
  isActive: boolean;
  isDigital: boolean;
  requiresShipping: boolean;
  metaTitle?: string;
  metaDescription?: string;
  createdAt: Date;
  updatedAt: Date;
  
  // Virtuals
  totalStock: number;
  totalValue: number;
  lowStockVariants: IProductVariant[];
}

const variantSchema = new mongoose.Schema({
  sku: { 
    type: String, 
    required: true,
    uppercase: true,
    trim: true 
  },
  barcode: { 
    type: String, 
    sparse: true 
  },
  attributes: { 
    type: Map, 
    of: String, 
    required: true 
  },
  price: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  cost: { 
    type: Number, 
    required: true, 
    min: 0 
  },
  stock: { 
    type: Number, 
    required: true, 
    min: 0,
    default: 0 
  },
  reservedStock: { 
    type: Number, 
    default: 0, 
    min: 0 
  },
  reorderLevel: { 
    type: Number, 
    default: 5 
  },
  reorderQuantity: { 
    type: Number, 
    default: 10 
  },
  minStock: { 
    type: Number, 
    default: 0 
  },
  maxStock: { 
    type: Number, 
    default: 1000 
  },
  weight: Number,
  dimensions: {
    length: Number,
    width: Number,
    height: Number,
    unit: { 
      type: String, 
      enum: ['cm', 'in'], 
      default: 'cm' 
    }
  },
  images: [{ 
    type: String 
  }],
  isActive: { 
    type: Boolean, 
    default: true 
  },
  lastStockUpdate: { 
    type: Date, 
    default: Date.now 
  }
}, { _id: false });

const productSchema = new mongoose.Schema({
  tenantId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Tenant', 
    required: true 
  },
  name: { 
    type: String, 
    required: true, 
    trim: true 
  },
  description: String,
  shortDescription: String,
  category: { 
    type: String, 
    required: true 
  },
  subcategory: String,
  brand: String,
  supplierId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Supplier' 
  },
  supplierSku: String,
  variants: [variantSchema],
  tags: [{ 
    type: String, 
    lowercase: true 
  }],
  attributes: { 
    type: Map, 
    of: [String] 
  },
  taxCategory: { 
    type: String, 
    enum: ['standard', 'reduced', 'zero', 'exempt'], 
    default: 'standard' 
  },
  unit: { 
    type: String, 
    default: 'pcs' 
  },
  isActive: { 
    type: Boolean, 
    default: true 
  },
  isDigital: { 
    type: Boolean, 
    default: false 
  },
  requiresShipping: { 
    type: Boolean, 
    default: true 
  },
  metaTitle: String,
  metaDescription: String
}, { 
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes
productSchema.index({ tenantId: 1, 'variants.sku': 1 }, { unique: true });
productSchema.index({ tenantId: 1, 'variants.barcode': 1 }, { sparse: true });
productSchema.index({ tenantId: 1, category: 1 });
productSchema.index({ tenantId: 1, brand: 1 });
productSchema.index({ tenantId: 1, tags: 1 });
productSchema.index({ tenantId: 1, name: 'text', description: 'text' });
productSchema.index({ tenantId: 1, isActive: 1 });
productSchema.index({ tenantId: 1, 'variants.isActive': 1 });
productSchema.index({ tenantId: 1, 'variants.stock': 1 });
productSchema.index({ tenantId: 1, createdAt: -1 });

// Virtual for available stock
productSchema.virtual('variants.availableStock').get(function(this: any) {
  return this.stock - this.reservedStock;
});

// Virtual for total product stock
productSchema.virtual('totalStock').get(function(this: IProduct) {
  return this.variants.reduce((sum, variant) => sum + variant.stock, 0);
});

// Virtual for total product value
productSchema.virtual('totalValue').get(function(this: IProduct) {
  return this.variants.reduce((sum, variant) => sum + (variant.stock * variant.cost), 0);
});

// Virtual for low stock variants
productSchema.virtual('lowStockVariants').get(function(this: IProduct) {
  return this.variants.filter(variant => 
    variant.isActive && variant.stock <= variant.reorderLevel
  );
});

// Method to get available stock for variant
productSchema.methods.getAvailableStock = function(sku: string): number {
  const variant = this.variants.find((v: IProductVariant) => v.sku === sku);
  if (!variant) return 0;
  return Math.max(0, variant.stock - variant.reservedStock);
};

// Method to reserve stock
productSchema.methods.reserveStock = function(sku: string, quantity: number): boolean {
  const variant = this.variants.find((v: IProductVariant) => v.sku === sku);
  if (!variant) return false;
  
  const available = variant.stock - variant.reservedStock;
  if (available >= quantity) {
    variant.reservedStock += quantity;
    return true;
  }
  return false;
};

// Method to release reserved stock
productSchema.methods.releaseStock = function(sku: string, quantity: number): boolean {
  const variant = this.variants.find((v: IProductVariant) => v.sku === sku);
  if (!variant) return false;
  
  if (variant.reservedStock >= quantity) {
    variant.reservedStock -= quantity;
    return true;
  }
  return false;
};

export const Product = mongoose.model<IProduct>('Product', productSchema);