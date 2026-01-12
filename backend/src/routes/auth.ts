// backend/src/routes/auth.ts
import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import jwt from 'jsonwebtoken';
import { User } from '../models/User';
import { Tenant } from '../models/Tenant';
import { requireAuth } from '../middleware/auth';
import logger from '../utils/logger';

const router = Router();

// Register new tenant and user
router.post(
  '/register',
  [
    body('tenant.name').notEmpty().trim(),
    body('tenant.email').isEmail().normalizeEmail(),
    body('tenant.slug').matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    body('user.email').isEmail().normalizeEmail(),
    body('user.password').isLength({ min: 8 }),
    body('user.name').notEmpty().trim()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { tenant, user } = req.body;

      // Check if tenant already exists
      const existingTenant = await Tenant.findOne({
        $or: [{ slug: tenant.slug }, { email: tenant.email }]
      });

      if (existingTenant) {
        return res.status(400).json({
          error: 'Tenant with this slug or email already exists'
        });
      }

      // Check if user already exists
      const existingUser = await User.findOne({ email: user.email });
      if (existingUser) {
        return res.status(400).json({
          error: 'User with this email already exists'
        });
      }

      // Create tenant
      const newTenant = new Tenant({
        ...tenant,
        plan: 'free',
        settings: {
          currency: 'USD',
          timezone: 'UTC',
          dateFormat: 'MM/DD/YYYY',
          lowStockThreshold: 5,
          autoReorder: false,
          taxRate: 0,
          enableBarcode: false,
          enableSerialTracking: false
        }
      });

      await newTenant.save();

      // Create user
      const newUser = new User({
        ...user,
        tenantId: newTenant._id,
        role: 'owner'
      });

      await newUser.save();

      // Generate tokens
      const authToken = newUser.generateAuthToken();
      const refreshToken = newUser.generateRefreshToken();

      res.status(201).json({
        message: 'Registration successful',
        user: {
          id: newUser._id,
          email: newUser.email,
          name: newUser.name,
          role: newUser.role,
          tenantId: newTenant._id,
          tenantName: newTenant.name,
          tenantSlug: newTenant.slug
        },
        tokens: {
          access: authToken,
          refresh: refreshToken
        }
      });

    } catch (error: any) {
      logger.error('Registration failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Login
router.post(
  '/login',
  [
    body('email').isEmail().normalizeEmail(),
    body('password').notEmpty()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { email, password } = req.body;

      // Find user
      const user = await User.findOne({ email })
        .populate('tenantId', 'name slug isActive settings');

      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      // Check if user is active
      if (!user.isActive) {
        return res.status(403).json({ error: 'Account is deactivated' });
      }

      // Check if tenant is active
      const tenant = user.tenantId as any;
      if (!tenant.isActive) {
        return res.status(403).json({ error: 'Tenant account is deactivated' });
      }

      // Check if account is locked
      if (user.isLocked()) {
        return res.status(423).json({
          error: 'Account is locked. Please contact administrator.'
        });
      }

      // Verify password
      const isValid = await user.comparePassword(password);
      if (!isValid) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      // Generate tokens
      const authToken = user.generateAuthToken();
      const refreshToken = user.generateRefreshToken();

      res.json({
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
          role: user.role,
          permissions: user.permissions,
          tenantId: tenant._id,
          tenantName: tenant.name,
          tenantSlug: tenant.slug,
          tenantSettings: tenant.settings
        },
        tokens: {
          access: authToken,
          refresh: refreshToken
        }
      });

    } catch (error: any) {
      logger.error('Login failed:', error);
      res.status(500).json({ error: error.message });
    }
  }
);

// Refresh token
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({ error: 'Refresh token required' });
    }

    // Verify refresh token
    const decoded = jwt.verify(
      refreshToken,
      process.env.JWT_REFRESH_SECRET!
    ) as any;

    // Find user
    const user = await User.findById(decoded.userId);
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Invalid token' });
    }

    // Check tenant
    const tenant = await Tenant.findById(user.tenantId);
    if (!tenant || !tenant.isActive) {
      return res.status(401).json({ error: 'Tenant is not active' });
    }

    // Generate new access token
    const newAccessToken = user.generateAuthToken();

    res.json({
      access: newAccessToken
    });

  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Refresh token expired' });
    }
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Invalid token' });
    }
    res.status(500).json({ error: error.message });
  }
});

// Get current user
router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.userId)
      .populate('tenantId', 'name slug isActive settings plan');
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      user: {
        id: user._id,
        email: user.email,
        name: user.name,
        role: user.role,
        permissions: user.permissions,
        tenantId: (user.tenantId as any)._id,
        tenantName: (user.tenantId as any).name,
        tenantSlug: (user.tenantId as any).slug,
        tenantSettings: (user.tenantId as any).settings
      }
    });

  } catch (error: any) {
    logger.error('Get user failed:', error);
    res.status(500).json({ error: error.message });
  }
});

// Logout
router.post('/logout', requireAuth, async (req, res) => {
  // In a stateless JWT system, client just discards the token
  // For enhanced security, you could implement a token blacklist
  res.json({ message: 'Logged out successfully' });
});

export default router;