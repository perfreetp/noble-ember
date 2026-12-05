/**
 * 单独初始化/播种数据库: npm run seed
 * (服务启动时也会自动建库播种,此脚本用于想提前生成库文件的场景)
 */
import { initSchema, seedIfEmpty, DB_PATH } from './db.js';

initSchema();
seedIfEmpty();
console.log(`[seed] 数据库就绪: ${DB_PATH}`);
process.exit(0);
