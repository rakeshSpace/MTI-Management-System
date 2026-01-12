import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { faker } from '@faker-js/faker';
import { databaseManager } from '../src/config/database';

dotenv.config();

interface SeedData {
  tenants: any[];
  users: any[];
  products: any[];
  suppliers: any[];
  orders: any[];
  purchaseOrders: any[];
}

async function seedDatabase() {
  console.log('🚀 Starting database seed...');
  
  try {
    // Connect to default database
    await databaseManager.connectDefault();
    
    // Clear existing data
    console.log('🗑️  Clearing existing data...');
    await mongoose.connection.db.dropDatabase();
    
    const seedData: SeedData = {
      tenants: [],
      users: [],
      products: [],
      suppliers: [],
      orders: [],
      purchaseOrders: []
    };

    // Create tenants
    console.log('🏢 Creating tenants...');
    const Tenant = mongoose.model('Tenant', {
      name: String,
      slug: String,
      email: String,
      settings: Object,
      plan: String
    });

    seedData.tenants = [
      {
        name: 'Fashion Store',
        slug: 'fashion-store',
        email: 'contact@fashion.com',
        plan: 'pro',
        settings: {
          currency: 'USD',
          timezone: 'America/New_York',
          lowStockThreshold: 5,
          autoReorder: true,
          taxRate: 8.5
        }
      },
      {
        name: 'Electronics Hub',
        slug: 'electronics-hub',
        email: 'contact@electronics.com',
        plan: 'enterprise',
        settings: {
          currency: 'USD',
          timezone: 'America/Los_Angeles',
          lowStockThreshold: 3,
          autoReorder: false,
          taxRate: 9.5
        }
      }
    ];

    const createdTenants = await Tenant.insertMany(seedData.tenants);
    console.log(`✅ Created ${createdTenants.length} tenants`);

    // Create users for each tenant
    console.log('👥 Creating users...');
    const User = mongoose.model('User', {
      tenantId: mongoose.Schema.Types.ObjectId,
      email: String,
      password: String,
      name: String,
      role: String,
      permissions: Object
    });

    const passwordHash = await bcrypt.hash('password123', 10);
    
    createdTenants.forEach(tenant => {
      const domain = tenant.slug.split('-')[0];
      
      seedData.users.push(
        {
          tenantId: tenant._id,
          email: `owner@${domain}.com`,
          password: passwordHash,
          name: `${tenant.name} Owner`,
          role: 'owner',
          permissions: {
            canViewProducts: true,
            canEditProducts: true,
            canViewOrders: true,
            canEditOrders: true,
            canViewCustomers: true,
            canEditCustomers: true,
            canViewReports: true,
            canManageUsers: true,
            canManageSettings: true
          }
        },
        {
          tenantId: tenant._id,
          email: `manager@${domain}.com`,
          password: passwordHash,
          name: `${tenant.name} Manager`,
          role: 'manager',
          permissions: {
            canViewProducts: true,
            canEditProducts: true,
            canViewOrders: true,
            canEditOrders: true,
            canViewCustomers: true,
            canEditCustomers: true,
            canViewReports: true,
            canManageUsers: false,
            canManageSettings: false
          }
        },
        {
          tenantId: tenant._id,
          email: `staff@${domain}.com`,
          password: passwordHash,
          name: `${tenant.name} Staff`,
          role: 'staff',
          permissions: {
            canViewProducts: true,
            canEditProducts: true,
            canViewOrders: true,
            canEditOrders: true,
            canViewCustomers: true,
            canEditCustomers: false,
            canViewReports: false,
            canManageUsers: false,
            canManageSettings: false
          }
        }
      );
    });

    const createdUsers = await User.insertMany(seedData.users);
    console.log(`✅ Created ${createdUsers.length} users`);

    // Create suppliers for each tenant
    console.log('🏭 Creating suppliers...');
    const Supplier = mongoose.model('Supplier', {
      tenantId: mongoose.Schema.Types.ObjectId,
      code: String,
      name: String,
      email: String,
      phone: String,
      address: Object
    });

    createdTenants.forEach(tenant => {
      for (let i = 1; i <= 5; i++) {
        seedData.suppliers.push({
          tenantId: tenant._id,
          code: `SUP${i.toString().padStart(3, '0')}`,
          name: faker.company.name(),
          email: faker.internet.email(),
          phone: faker.phone.number(),
          address: {
            street: faker.location.streetAddress(),
            city: faker.location.city(),
            state: faker.location.state(),
            country: 'US',
            postalCode: faker.location.zipCode()
          }
        });
      }
    });

    const createdSuppliers = await Supplier.insertMany(seedData.suppliers);
    console.log(`✅ Created ${createdSuppliers.length} suppliers`);

    // Create products for each tenant
    console.log('📦 Creating products...');
    
    createdTenants.forEach(async (tenant) => {
      // Connect to tenant database
      const tenantConnection = await databaseManager.getTenantConnection(tenant._id.toString());
      
      // Create models for tenant database
      const Product = tenantConnection.model('Product', {
        tenantId: mongoose.Schema.Types.ObjectId,
        name: String,
        category: String,
        variants: Array,
        supplierId: mongoose.Schema.Types.ObjectId
      });

      const StockMovement = tenantConnection.model('StockMovement', {
        tenantId: mongoose.Schema.Types.ObjectId,
        productId: mongoose.Schema.Types.ObjectId,
        variantSku: String,
        type: String,
        quantity: Number,
        previousStock: Number,
        newStock: Number
      });

      const categories = tenant.slug.includes('fashion') 
        ? ['T-Shirts', 'Jeans', 'Dresses', 'Jackets', 'Shoes']
        : ['Laptops', 'Phones', 'Tablets', 'Accessories', 'Gaming'];

      const products = [];
      const stockMovements = [];

      for (let i = 1; i <= 50; i++) {
        const category = faker.helpers.arrayElement(categories);
        const productName = faker.commerce.productName();
        const basePrice = faker.number.float({ min: 10, max: 500, precision: 0.01 });
        const baseCost = basePrice * 0.6;
        
        const variants = [];
        const sizes = ['S', 'M', 'L', 'XL'];
        const colors = ['Red', 'Blue', 'Green', 'Black', 'White'];
        
        // Create variants (3-5 per product)
        const variantCount = faker.number.int({ min: 3, max: 5 });
        const selectedSizes = faker.helpers.arrayElements(sizes, variantCount);
        const selectedColors = faker.helpers.arrayElements(colors, variantCount);
        
        for (let j = 0; j < variantCount; j++) {
          const sku = `${category.substring(0, 3).toUpperCase()}-${selectedSizes[j]}-${selectedColors[j].substring(0, 3).toUpperCase()}-${i}`;
          const stock = faker.number.int({ min: 0, max: 100 });
          const reorderLevel = faker.number.int({ min: 5, max: 20 });
          
          variants.push({
            sku,
            attributes: {
              size: selectedSizes[j],
              color: selectedColors[j]
            },
            price: basePrice + faker.number.float({ min: -5, max: 5, precision: 0.01 }),
            cost: baseCost + faker.number.float({ min: -3, max: 3, precision: 0.01 }),
            stock,
            reorderLevel,
            isActive: true
          });

          // Create initial stock movement
          if (stock > 0) {
            stockMovements.push({
              tenantId: tenant._id,
              productId: null, // Will be set after product creation
              variantSku: sku,
              type: 'purchase',
              quantity: stock,
              previousStock: 0,
              newStock: stock,
              createdAt: faker.date.past()
            });
          }
        }

        const product = {
          tenantId: tenant._id,
          name: productName,
          category,
          description: faker.commerce.productDescription(),
          supplierId: faker.helpers.arrayElement(createdSuppliers
            .filter(s => s.tenantId.toString() === tenant._id.toString())
            .map(s => s._id)),
          variants,
          isActive: true
        };

        products.push(product);
      }

      // Insert products
      const createdProducts = await Product.insertMany(products);
      console.log(`✅ Created ${createdProducts.length} products for ${tenant.name}`);

      // Update stock movements with product IDs and save
      for (let i = 0; i < createdProducts.length; i++) {
        const product = createdProducts[i];
        const productMovements = stockMovements.slice(i * 3, (i + 1) * 3);
        
        for (const movement of productMovements) {
          movement.productId = product._id;
        }
      }

      // Filter out null product movements and save
      const validMovements = stockMovements.filter(m => m.productId);
      if (validMovements.length > 0) {
        await StockMovement.insertMany(validMovements);
        console.log(`✅ Created ${validMovements.length} stock movements for ${tenant.name}`);
      }
    });

    console.log('🎉 Seed completed successfully!');
    console.log('\n📋 Summary:');
    console.log(`   Tenants: ${createdTenants.length}`);
    console.log(`   Users: ${createdUsers.length}`);
    console.log(`   Suppliers: ${createdSuppliers.length}`);
    console.log(`   Products: ~50 per tenant`);
    
    console.log('\n🔐 Test Credentials:');
    console.log('===================');
    
    createdTenants.forEach(tenant => {
      const domain = tenant.slug.split('-')[0];
      console.log(`\n${tenant.name}:`);
      console.log(`   Tenant Slug: ${tenant.slug}`);
      console.log(`   Owner: owner@${domain}.com / password123`);
      console.log(`   Manager: manager@${domain}.com / password123`);
      console.log(`   Staff: staff@${domain}.com / password123`);
    });

    process.exit(0);

  } catch (error) {
    console.error('❌ Seed failed:', error);
    process.exit(1);
  }
}

seedDatabase();