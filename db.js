const { Pool } = require('pg');

const pool = new Pool({
  user: 'admin', // หรือ postgres
  host: 'localhost',
  database: 'inven_project1003db',
  password: '',  // ใส่รหัสผ่านหากมี
  port: 5432,
});

module.exports = pool;