// frontend/src/services/api.ts
import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';

class ApiService {
  private api: AxiosInstance;

  constructor() {
    this.api = axios.create({
      baseURL: process.env.REACT_APP_API_URL,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Request interceptor
    this.api.interceptors.request.use(
      (config) => {
        const token = localStorage.getItem('accessToken');
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
        
        // Add tenant ID from localStorage if available
        const tenantSlug = localStorage.getItem('tenantSlug');
        if (tenantSlug) {
          config.headers['x-tenant-id'] = tenantSlug;
        }
        
        return config;
      },
      (error) => {
        return Promise.reject(error);
      }
    );

    // Response interceptor
    this.api.interceptors.response.use(
      (response) => response,
      async (error) => {
        const originalRequest = error.config;

        // Handle token refresh
        if (error.response?.status === 401 && !originalRequest._retry) {
          originalRequest._retry = true;

          try {
            const refreshToken = localStorage.getItem('refreshToken');
            if (!refreshToken) {
              throw new Error('No refresh token available');
            }

            const response = await axios.post(
              `${process.env.REACT_APP_API_URL}/auth/refresh`,
              { refreshToken }
            );

            const { access } = response.data;
            localStorage.setItem('accessToken', access);

            // Retry the original request
            originalRequest.headers.Authorization = `Bearer ${access}`;
            return this.api(originalRequest);
          } catch (refreshError) {
            // Clear tokens and redirect to login
            localStorage.removeItem('accessToken');
            localStorage.removeItem('refreshToken');
            localStorage.removeItem('user');
            window.location.href = '/login';
            return Promise.reject(refreshError);
          }
        }

        return Promise.reject(error);
      }
    );
  }

  // Auth
  async login(email: string, password: string) {
    const response = await this.api.post('/auth/login', { email, password });
    return response.data;
  }

  async register(tenant: any, user: any) {
    const response = await this.api.post('/auth/register', { tenant, user });
    return response.data;
  }

  async getCurrentUser() {
    const response = await this.api.get('/auth/me');
    return response.data;
  }

  // Dashboard
  async getDashboardData() {
    const response = await this.api.get('/dashboard');
    return response.data;
  }

  async getLowStockItems(limit?: number) {
    const params = limit ? { limit } : {};
    const response = await this.api.get('/dashboard/low-stock', { params });
    return response.data;
  }

  async getTopSellers(days?: number, limit?: number) {
    const params: any = {};
    if (days) params.days = days;
    if (limit) params.limit = limit;
    const response = await this.api.get('/dashboard/top-sellers', { params });
    return response.data;
  }

  // Products
  async getProducts(params?: {
    page?: number;
    limit?: number;
    category?: string;
    search?: string;
    lowStock?: boolean;
    active?: boolean;
  }) {
    const response = await this.api.get('/products', { params });
    return response.data;
  }

  async getProduct(id: string) {
    const response = await this.api.get(`/products/${id}`);
    return response.data;
  }

  async createProduct(productData: any) {
    const response = await this.api.post('/products', productData);
    return response.data;
  }

  async updateProduct(id: string, productData: any) {
    const response = await this.api.put(`/products/${id}`, productData);
    return response.data;
  }

  async deleteProduct(id: string) {
    const response = await this.api.delete(`/products/${id}`);
    return response.data;
  }

  async updateStock(
    productId: string,
    sku: string,
    data: { quantity: number; type: string; notes?: string }
  ) {
    const response = await this.api.post(
      `/products/${productId}/variants/${sku}/stock`,
      data
    );
    return response.data;
  }

  async checkStock(items: Array<{ productId: string; variantSku: string; quantity: number }>) {
    const response = await this.api.post('/products/check-stock', { items });
    return response.data;
  }

  // Orders
  async getOrders(params?: {
    page?: number;
    limit?: number;
    status?: string;
    customer?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const response = await this.api.get('/orders', { params });
    return response.data;
  }

  async getOrder(id: string) {
    const response = await this.api.get(`/orders/${id}`);
    return response.data;
  }

  async createOrder(orderData: any) {
    const response = await this.api.post('/orders', orderData);
    return response.data;
  }

  async updateOrder(id: string, orderData: any) {
    const response = await this.api.put(`/orders/${id}`, orderData);
    return response.data;
  }

  async processOrder(id: string) {
    const response = await this.api.post(`/orders/${id}/process`);
    return response.data;
  }

  async cancelOrder(id: string, reason?: string) {
    const response = await this.api.post(`/orders/${id}/cancel`, { reason });
    return response.data;
  }

  // Purchase Orders
  async getPurchaseOrders(params?: {
    page?: number;
    limit?: number;
    status?: string;
    supplier?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const response = await this.api.get('/purchase-orders', { params });
    return response.data;
  }

  async getPurchaseOrder(id: string) {
    const response = await this.api.get(`/purchase-orders/${id}`);
    return response.data;
  }

  async createPurchaseOrder(poData: any) {
    const response = await this.api.post('/purchase-orders', poData);
    return response.data;
  }

  async updatePurchaseOrder(id: string, poData: any) {
    const response = await this.api.put(`/purchase-orders/${id}`, poData);
    return response.data;
  }

  async receivePurchaseOrder(id: string, items: any[]) {
    const response = await this.api.post(`/purchase-orders/${id}/receive`, { items });
    return response.data;
  }

  // Suppliers
  async getSuppliers(params?: {
    page?: number;
    limit?: number;
    search?: string;
    active?: boolean;
  }) {
    const response = await this.api.get('/suppliers', { params });
    return response.data;
  }

  async getSupplier(id: string) {
    const response = await this.api.get(`/suppliers/${id}`);
    return response.data;
  }

  async createSupplier(supplierData: any) {
    const response = await this.api.post('/suppliers', supplierData);
    return response.data;
  }

  async updateSupplier(id: string, supplierData: any) {
    const response = await this.api.put(`/suppliers/${id}`, supplierData);
    return response.data;
  }

  // Generic request method
  async request<T = any>(config: AxiosRequestConfig): Promise<T> {
    const response = await this.api(config);
    return response.data;
  }
}

export const api = new ApiService();