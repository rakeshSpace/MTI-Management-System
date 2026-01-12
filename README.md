# Multi-Tenant Inventory Management System

A SaaS platform for businesses to manage inventory, suppliers, and orders with complete data isolation.

## Features

###  Core Features Implemented
1. **Multi-Tenant Architecture** - Each tenant has isolated data
2. **Product Variants Management** - Support for size/color combinations
3. **Real-time Stock Management** - Track all stock movements
4. **Smart Low-Stock Alerts** - Consider pending purchase orders
5. **Purchase Order Management** - Full PO lifecycle
6. **Dashboard & Analytics** - Performance optimized (<2s with 10k+ products)
7. **Role-Based Access Control** - Owner/Manager/Staff roles

### Technical Stack
- **Frontend**: React, TypeScript, Material-UI, Socket.io Client
- **Backend**: Node.js, Express, TypeScript, MongoDB, Mongoose
- **Real-time**: Socket.io, Redis
- **Deployment**: Docker, Docker Compose

## Setup Instructions

### Prerequisites
- Docker & Docker Compose
- Node.js 18+ (for local development)

### Quick Start with Docker
```bash
# Clone repository
git clone <repository-url>
cd inventory-saas

# Start all services
docker-compose up -d

# Access applications
Frontend: http://localhost:3000
Backend API: http://localhost:5000
MongoDB: localhost:27017
Redis: localhost:6379