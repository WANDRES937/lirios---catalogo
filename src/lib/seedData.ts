import type { Product } from '../types';

export const HERO_IMAGE_PATH = '/src/assets/images/hero_lirios_perfumes_1795621238727.jpg';

export const STUDIO_ASSET_OPTIONS = [
  {
    label: 'Perfume Ámbar Nocturno',
    url: '/src/assets/images/product_perfume_oud_1795546385397.jpg',
  },
  {
    label: 'Perfume Cristal Floral',
    url: '/src/assets/images/product_perfume_floral_1795546386849.jpg',
  },
  {
    label: 'Joyería Oro Vermeil',
    url: '/src/assets/images/product_accessory_jewelry_1795546386026.jpg',
  },
  {
    label: 'Atomizador & Brazalete',
    url: '/src/assets/images/product_accessory_atomizer_1795546386952.jpg',
  },
];

export const STARTER_PRODUCTS: Omit<Product, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'perf-ambar-nocturno',
    sku: 'MA-PRF-001',
    name: 'Ámbar Nocturno Extrait',
    category: 'Perfumes',
    subtitle: 'Oud ahumado · Vainilla negra · 100 ml',
    description:
      'Fragancia de autor con estela profunda de madera de agar, resina de ámbar dorado y especias cálidas de larga duración.',
    price: 245000,
    cost: 128000,
    stock: 14,
    minStock: 4,
    imageUrl: '/src/assets/images/product_perfume_oud_1795546385397.jpg',
    driveFileId: '',
    active: true,
  },
  {
    id: 'perf-jardin-champagne',
    sku: 'MA-PRF-002',
    name: 'Jardín de Bergamota EDP',
    category: 'Perfumes',
    subtitle: 'Bergamota · Rosa blanca · Almizcle · 100 ml',
    description:
      'Eau de Parfum luminoso de salida cítrica y corazón floral limpio, ideal para uso diario y climas cálidos.',
    price: 215000,
    cost: 112000,
    stock: 9,
    minStock: 4,
    imageUrl: '/src/assets/images/product_perfume_floral_1795546386849.jpg',
    driveFileId: '',
    active: true,
  },
  {
    id: 'acc-set-vermeil',
    sku: 'MA-ACC-001',
    name: 'Set Argollas & Cadena Vermeil',
    category: 'Accesorios',
    subtitle: 'Baño en oro 18k · Hipoalergénico',
    description:
      'Conjunto de argollas escultóricas y cadena espiga en acero quirúrgico con triple baño de oro de 18 quilates resistente al agua.',
    price: 138000,
    cost: 62000,
    stock: 18,
    minStock: 5,
    imageUrl: '/src/assets/images/product_accessory_jewelry_1795546386026.jpg',
    driveFileId: '',
    active: true,
  },
  {
    id: 'acc-atomizador-bronce',
    sku: 'MA-ACC-002',
    name: 'Atomizador Portátil & Pulsera Cuero',
    category: 'Accesorios',
    subtitle: 'Bronce cepillado 10 ml · Cuero trenzado',
    description:
      'Dúo de viaje compuesto por atomizador recargable antigoteo de 10 ml en aluminio anodizado y pulsera tejida con broche dorado.',
    price: 98000,
    cost: 44000,
    stock: 12,
    minStock: 4,
    imageUrl: '/src/assets/images/product_accessory_atomizer_1795546386952.jpg',
    driveFileId: '',
    active: true,
  },
];
