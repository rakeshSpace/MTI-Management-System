// backend/src/models/User.ts
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

export interface IUser extends mongoose.Document {
  tenantId: mongoose.Types.ObjectId;
  email: string;
  password: string;
  name: string;
  phone?: string;
  role: 'owner' | 'manager' | 'staff' | 'viewer';
  department?: string;
  permissions: {
    canViewProducts: boolean;
    canEditProducts: boolean;
    canViewOrders: boolean;
    canEditOrders: boolean;
    canViewCustomers: boolean;
    canEditCustomers: boolean;
    canViewReports: boolean;
    canManageUsers: boolean;
    canManageSettings: boolean;
  };
  isActive: boolean;
  lastLogin?: Date;
  loginAttempts: number;
  lockUntil?: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
  generateAuthToken(): string;
  generateRefreshToken(): string;
  isLocked(): boolean;
  incrementLoginAttempts(): Promise<void>;
  resetLoginAttempts(): Promise<void>;
}

const userSchema = new mongoose.Schema({
  tenantId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Tenant', 
    required: true 
  },
  email: { 
    type: String, 
    required: true, 
    lowercase: true, 
    unique: true,
    match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ 
  },
  password: { 
    type: String, 
    required: true, 
    minlength: 8 
  },
  name: { 
    type: String, 
    required: true, 
    trim: true 
  },
  phone: String,
  role: { 
    type: String, 
    enum: ['owner', 'manager', 'staff', 'viewer'], 
    default: 'staff' 
  },
  department: String,
  permissions: {
    canViewProducts: { type: Boolean, default: true },
    canEditProducts: { type: Boolean, default: false },
    canViewOrders: { type: Boolean, default: true },
    canEditOrders: { type: Boolean, default: false },
    canViewCustomers: { type: Boolean, default: true },
    canEditCustomers: { type: Boolean, default: false },
    canViewReports: { type: Boolean, default: false },
    canManageUsers: { type: Boolean, default: false },
    canManageSettings: { type: Boolean, default: false }
  },
  isActive: { 
    type: Boolean, 
    default: true 
  },
  lastLogin: Date,
  loginAttempts: { 
    type: Number, 
    default: 0 
  },
  lockUntil: Date
}, { 
  timestamps: true,
  toJSON: { 
    transform: function(doc, ret) {
      delete ret.password;
      delete ret.loginAttempts;
      delete ret.lockUntil;
      return ret;
    }
  }
});

// Indexes
userSchema.index({ tenantId: 1, email: 1 }, { unique: true });
userSchema.index({ tenantId: 1, role: 1 });
userSchema.index({ isActive: 1 });
userSchema.index({ 'permissions.canManageUsers': 1 });

// Hash password before saving
userSchema.pre('save', async function(next) {
  const user = this as IUser;
  
  if (!user.isModified('password')) return next();
  
  try {
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(user.password, salt);
    next();
  } catch (error: any) {
    next(error);
  }
});

// Set default permissions based on role
userSchema.pre('save', function(next) {
  const user = this as IUser;
  
  if (user.isModified('role')) {
    switch (user.role) {
      case 'owner':
        user.permissions = {
          canViewProducts: true,
          canEditProducts: true,
          canViewOrders: true,
          canEditOrders: true,
          canViewCustomers: true,
          canEditCustomers: true,
          canViewReports: true,
          canManageUsers: true,
          canManageSettings: true
        };
        break;
      case 'manager':
        user.permissions = {
          canViewProducts: true,
          canEditProducts: true,
          canViewOrders: true,
          canEditOrders: true,
          canViewCustomers: true,
          canEditCustomers: true,
          canViewReports: true,
          canManageUsers: false,
          canManageSettings: false
        };
        break;
      case 'staff':
        user.permissions = {
          canViewProducts: true,
          canEditProducts: true,
          canViewOrders: true,
          canEditOrders: true,
          canViewCustomers: true,
          canEditCustomers: false,
          canViewReports: false,
          canManageUsers: false,
          canManageSettings: false
        };
        break;
      case 'viewer':
        user.permissions = {
          canViewProducts: true,
          canEditProducts: false,
          canViewOrders: true,
          canEditOrders: false,
          canViewCustomers: true,
          canEditCustomers: false,
          canViewReports: true,
          canManageUsers: false,
          canManageSettings: false
        };
        break;
    }
  }
  
  next();
});

// Instance methods
userSchema.methods.comparePassword = async function(
  candidatePassword: string
): Promise<boolean> {
  const user = this as IUser;
  
  if (user.isLocked()) {
    throw new Error('Account is locked. Please contact administrator.');
  }
  
  const isMatch = await bcrypt.compare(candidatePassword, user.password);
  
  if (!isMatch) {
    await user.incrementLoginAttempts();
    return false;
  }
  
  await user.resetLoginAttempts();
  user.lastLogin = new Date();
  await user.save();
  
  return true;
};

userSchema.methods.generateAuthToken = function(): string {
  const user = this as IUser;
  
  return jwt.sign(
    {
      userId: user._id,
      tenantId: user.tenantId,
      email: user.email,
      role: user.role,
      permissions: user.permissions
    },
    process.env.JWT_SECRET!,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

userSchema.methods.generateRefreshToken = function(): string {
  const user = this as IUser;
  
  return jwt.sign(
    {
      userId: user._id,
      tenantId: user.tenantId
    },
    process.env.JWT_REFRESH_SECRET!,
    { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d' }
  );
};

userSchema.methods.isLocked = function(): boolean {
  const user = this as IUser;
  
  if (user.lockUntil && user.lockUntil > new Date()) {
    return true;
  }
  
  return user.loginAttempts >= 5;
};

userSchema.methods.incrementLoginAttempts = async function(): Promise<void> {
  const user = this as IUser;
  
  user.loginAttempts += 1;
  
  if (user.loginAttempts >= 5 && !user.lockUntil) {
    // Lock account for 30 minutes
    user.lockUntil = new Date(Date.now() + 30 * 60 * 1000);
  }
  
  await user.save();
};

userSchema.methods.resetLoginAttempts = async function(): Promise<void> {
  const user = this as IUser;
  
  user.loginAttempts = 0;
  user.lockUntil = undefined;
  await user.save();
};

export const User = mongoose.model<IUser>('User', userSchema);