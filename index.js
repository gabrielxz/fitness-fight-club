// Required imports
const express = require('express');
const axios = require('axios');
const { Pool } = require('pg');

// Initialize the app
const app = express();

// Set the port
const PORT = process.env.PORT || 3000;

// Set the view engine to EJS
app.set('view engine', 'ejs');

// Serve static files from the public directory
app.use(express.static('public'));

// Database connection pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

// Test the database connection
pool.query('SELECT NOW()', (err, res) => {
  if (err) {
    console.error('Error connecting to the database:', err);
  } else {
    console.log('Database connected successfully:', res.rows[0]);
  }
});

// Define the main route
app.get('/', async (req, res) => {
  try {
    const result = await pool.query('SELECT DISTINCT name, access_token, refresh_token, expires_at FROM authorized_users');
    const authorizedUsers = await Promise.all(result.rows.map(async (user) => {
      try {
        user.name = user.name.replace(/\s+/g, ' ').trim();

        if (user.expires_at < Date.now() / 1000) {
          const refreshResponse = await axios.post('https://www.strava.com/oauth/token', {
            client_id: process.env.CLIENT_ID,
            client_secret: process.env.CLIENT_SECRET,
            grant_type: 'refresh_token',
            refresh_token: user.refresh_token
          });

          user.access_token = refreshResponse.data.access_token;
          user.refresh_token = refreshResponse.data.refresh_token;
          user.expires_at = refreshResponse.data.expires_at;

          const updateQuery = 'UPDATE authorized_users SET access_token = $1, refresh_token = $2, expires_at = $3 WHERE name = $4';
          await pool.query(updateQuery, [user.access_token, user.refresh_token, user.expires_at, user.name]);
        }

        const startDate = new Date('2024-10-07').getTime() / 1000;
        const endDate = new Date('2025-01-12').getTime() / 1000;

        let allActivities = [];
        let page = 1;
        let hasMoreActivities = true;

        while (hasMoreActivities) {
          const activitiesResponse = await axios.get('https://www.strava.com/api/v3/athlete/activities', {
            headers: { Authorization: `Bearer ${user.access_token}` },
            params: { after: startDate, before: endDate, page: page, per_page: 30 }
          });

          allActivities = allActivities.concat(activitiesResponse.data);
          hasMoreActivities = activitiesResponse.data.length === 30;
          page++;
        }

        const totalWeeks = Math.ceil((endDate - startDate) / (7 * 24 * 60 * 60));
        const totalDuration = allActivities.reduce((sum, activity) => sum + activity.moving_time, 0);
        const weeklyAverage = (totalDuration / totalWeeks / 3600).toFixed(2);

        return { name: user.name, weeklyAverage };
      } catch (error) {
        console.error(`Error fetching activities for ${user.name}:`, error.message);
        return { name: user.name, weeklyAverage: '0.00' };
      }
    }));

    res.render('index', { authorizedUsers });
  } catch (error) {
    console.error('Error fetching authorized users:', error);
    res.status(500).send('Error fetching authorized users');
  }
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server started on http://localhost:${PORT}`);
});
