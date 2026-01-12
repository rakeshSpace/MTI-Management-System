// backend/src/models/Alert.ts
import mongoose from 'mongoose';

export interface IAlert extends mongoose.Document {
  tenantId: mongoose.Types.ObjectId;
  type: 'low_stock' | 'reorder' | 'expiry' | 'po_due' | 'system' | 'custom';
  priority: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  message: string;
  data?: any;
  readBy: mongoose.Types.ObjectId[];
  resolved: boolean;
  resolvedBy?: mongoose.Types.ObjectId;
  resolvedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const alertSchema = new mongoose.Schema({
  tenantId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Tenant', 
    required: true 
  },
  type: { 
    type: String, 
    enum: ['low_stock', 'reorder', 'expiry', 'po_due', 'system', 'custom'],
    required: true 
  },
  priority: { 
    type: String, 
    enum: ['low', 'medium', 'high', 'critical'],
    default: 'medium' 
  },
  title: { 
    type: String, 
    required: true 
  },
  message: { 
    type: String, 
    required: true 
  },
  data: mongoose.Schema.Types.Mixed,
  readBy: [{ 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  }],
  resolved: { 
    type: Boolean, 
    default: false 
  },
  resolvedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  },
  resolvedAt: Date,
  expiresAt: Date
}, { 
  timestamps: true 
});

// Indexes
alertSchema.index({ tenantId: 1, type: 1 });
alertSchema.index({ tenantId: 1, priority: 1 });
alertSchema.index({ tenantId: 1, resolved: 1 });
alertSchema.index({ tenantId: 1, createdAt: -1 });
alertSchema.index({ tenantId: 1, expiresAt: 1 });
alertSchema.index({ 
  tenantId: 1, 
  resolved: 1, 
  priority: 1, 
  createdAt: -1 
});

// Method to mark as read
alertSchema.methods.markAsRead = function(userId: mongoose.Types.ObjectId): boolean {
  const alert = this as IAlert;
  
  if (!alert.readBy.includes(userId)) {
    alert.readBy.push(userId);
    return true;
  }
  return false;
};

// Method to mark as resolved
alertSchema.methods.resolve = function(userId: mongoose.Types.ObjectId): void {
  const alert = this as IAlert;
  
  alert.resolved = true;
  alert.resolvedBy = userId;
  alert.resolvedAt = new Date();
};

export const Alert = mongoose.model<IAlert>('Alert', alertSchema);