// Import required modules
const express = require('express');
const axios = require('axios');
const { Pool } = require('pg');

// Initialize Express app
const app = express();

// Set up the view engine as EJS
app.set('view engine', 'ejs');

// Serve static files from the "public" folder
app.use(express.static('public'));

// Set up the port
const PORT = process.env.PORT || 3000;

// Configure the database connection pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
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
    const authorizedUsers = await Promise.all(
      result.rows.map(async (user) => {
        try {
          user.name = user.name.replace(/\s+/g, ' ').trim();

          if (user.expires_at < Date.now() / 1000) {
            const refreshResponse = await axios.post('https://www.strava.com/oauth/token', {
              client_id: process.env.CLIENT_ID,
              client_secret: process.env.CLIENT_SECRET,
              grant_type: 'refresh_token',
              refresh_token: user.refresh_token,
            });

            user.access_token = refreshResponse.data.access_token;
            user.refresh_token = refreshResponse.data.refresh_token;
            user.expires_at = refreshResponse.data.expires_at;

            const updateQuery =
              'UPDATE authorized_users SET access_token = $1, refresh_token = $2, expires_at = $3 WHERE name = $4';
            await pool.query(updateQuery, [user.access_token, user.refresh_token, user.expires_at, user.name]);
          }

          const previousStartDate = new Date('2024-10-07').getTime() / 1000;
          const previousEndDate = new Date('2025-01-12').getTime() / 1000;
          const currentStartDate = new Date('2025-01-20').getTime() / 1000;
          const currentDate = Date.now() / 1000;

          const calculateWeeks = (startDate, endDate) => {
            const millisecondsPerWeek = 7 * 24 * 60 * 60 * 1000;
            return (endDate - startDate) / millisecondsPerWeek; // Fractional weeks
          };

          const fetchActivities = async (startDate, endDate) => {
            let allActivities = [];
            let page = 1;
            let hasMoreActivities = true;

            while (hasMoreActivities) {
              const activitiesResponse = await axios.get('https://www.strava.com/api/v3/athlete/activities', {
                headers: { Authorization: `Bearer ${user.access_token}` },
                params: { after: startDate, before: endDate, page: page, per_page: 30 },
              });

              allActivities = allActivities.concat(activitiesResponse.data);
              hasMoreActivities = activitiesResponse.data.length === 30;
              page++;
            }

            return allActivities;
          };

          const previousActivities = await fetchActivities(previousStartDate, previousEndDate);
          const currentActivities = await fetchActivities(currentStartDate, currentDate);

          const previousWeeksElapsed = Math.ceil((previousEndDate - previousStartDate) / (7 * 24 * 60 * 60));
          const currentWeeksElapsed = calculateWeeks(currentStartDate * 1000, currentDate * 1000);

          const calculateAverage = (activities, weeks) => {
            const totalDuration = activities.reduce((sum, activity) => sum + activity.moving_time, 0);
            return (totalDuration / weeks / 3600).toFixed(2); // Convert to hours and calculate weekly average
          };

          const previousAverage = calculateAverage(previousActivities, previousWeeksElapsed);
          const currentAverage = calculateAverage(currentActivities, currentWeeksElapsed);

          return { name: user.name, previousAverage, currentAverage };
        } catch (error) {
          console.error(`Error fetching activities for ${user.name}:`, error.message);
          return { name: user.name, previousAverage: '0.00', currentAverage: '0.00' };
        }
      })
    );

    res.render('index', { authorizedUsers });
  } catch (error) {
    console.error('Error fetching authorized users:', error);
    res.status(500).send('Error fetching authorized users');
  }
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
