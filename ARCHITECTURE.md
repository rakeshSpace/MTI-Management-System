# ARCHITECTURE.md - Multi-Tenant Inventory Management System

## 1. Multi-Tenancy Approach

**Chosen Strategy: Schema-Based Isolation with Row-Level Filtering**

### Why This Approach?
- **Separate Databases**: Too expensive, hard to scale, complex migrations
- **Single Database with Row-Level**: Simple but risky data leaks
- **Schema-Based (Chosen)**: Balanced approach using MongoDB's database-per-tenant pattern

### Implementation:
- Each tenant gets their own MongoDB database: `inventory_tenant1`, `inventory_tenant2`
- Database names include tenant ID for isolation
- All tenant-specific collections exist in their own database
- Shared collections (like Tenant metadata) in main database

### Pros:
- Complete data isolation at database level
- Easy backup/restore per tenant
- Better performance (no WHERE tenant_id clauses)
- Simple data migration if tenant leaves

### Cons:
- More database connections
- Schema changes require multi-database updates
- Slightly more complex connection pooling

## 2. Data Modeling Decisions

### 2.1 Product Variants in MongoDB
**Approach: Embedded Document Pattern**
```javascript
{
  _id: "product_123",
  tenantId: "tenant_1",
  name: "T-shirt",
  description: "Cotton T-shirt",
  basePrice: 29.99,
  variants: [
    {
      sku: "TSHIRT-SM-RED",
      attributes: { size: "S", color: "Red" },
      price: 29.99,
      stock: 50,
      reorderLevel: 10
    },
    // ... 8 more variants
  ],
  category: "Apparel",
  supplierId: "supp_456"
}