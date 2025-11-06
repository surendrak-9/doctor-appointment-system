const mysql = require('mysql2');

// Create a connection pool to the MySQL database
const pool = mysql.createPool({
  host: 'localhost',      // Update with your MySQL host
  user: 'root',           // Update with your MySQL user
  password: 'Surendra@143',           // Update with your MySQL password
  database: 'doctor_appointment_system', // Update with your database name
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Export the pool for use in other modules
module.exports = pool.promise();

// Test the connection
pool.getConnection()
  .then(connection => {
    console.log('Database connection successful');
    connection.release();
  })
  .catch(error => {
    console.error('Database connection failed:', error);
  });
