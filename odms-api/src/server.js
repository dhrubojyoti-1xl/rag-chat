import http from 'http';
import app from './app.js';
import config from './config/index.js';
import { initSocket } from './config/socket.js';
import prisma from './config/database.js';
import { initCronJobs } from './jobs/index.js';

const server = http.createServer(app);

// Initialize Socket.io
initSocket(server);

const startServer = async () => {
  try {
    // Test database connection
    await prisma.$connect();
    console.log('Database connected successfully');

    // Initialize scheduled cron jobs (expiry reminders, auto-archive)
    initCronJobs();

    server.listen(config.port, () => {
      console.log(`Server running on port ${config.port} in ${config.nodeEnv} mode`);
      console.log(`API: http://localhost:${config.port}/api`);
      console.log(`Health: http://localhost:${config.port}/api/health`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received. Shutting down gracefully...');
  await prisma.$disconnect();
  server.close(() => process.exit(0));
});

process.on('SIGINT', async () => {
  console.log('SIGINT received. Shutting down...');
  await prisma.$disconnect();
  server.close(() => process.exit(0));
});

startServer();
