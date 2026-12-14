import { PrismaClient } from '@prisma/client';

// Reuse PrismaClient across hot reloads in development. Without this Next.js
// dev mode opens a new pool every reload and exhausts Postgres connections.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
