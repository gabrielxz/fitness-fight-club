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

// Fetch and cache activities
const fetchAndCacheActivities = async (user, startDate, endDate) => {
  console.log(`Fetching activities for ${user.name}...`);
  console.log(`Date range: ${new Date(startDate * 1000).toISOString()} to ${new Date(endDate * 1000).toISOString()}`);

  let allActivities = [];
  let page = 1;
  let hasMoreActivities = true;

  while (hasMoreActivities) {
    try {
      const activitiesResponse = await axios.get('https://www.strava.com/api/v3/athlete/activities', {
        headers: { Authorization: `Bearer ${user.access_token}` },
        params: { after: startDate, before: endDate, page: page, per_page: 30 },
      });

      const activities = activitiesResponse.data;

      for (const activity of activities) {
        const activityStart = new Date(activity.start_date).toISOString();
        console.log(`Checking ${user.name}'s activity: ID=${activity.id}, Start=${activity.start_date}`);

        // Ensure Gabriel’s activities match expected range
        if (activityStart < new Date(startDate * 1000).toISOString() || activityStart > new Date(endDate * 1000).toISOString()) {
          console.log(`⚠️ Activity ${activity.id} is out of range. Skipping.`);
          continue;
        }

        console.log(`✅ Ready to insert: ID=${activity.id}, User=${user.name}`);

        // Attempt to insert into database
        try {
          const insertResult = await pool.query(
            `INSERT INTO user_activities (user_name, activity_id, start_date, moving_time) 
             VALUES ($1, $2, $3, $4) 
             ON CONFLICT (activity_id) DO UPDATE 
             SET start_date = EXCLUDED.start_date, moving_time = EXCLUDED.moving_time
             RETURNING *`,
            [user.name, activity.id, activityStart, activity.moving_time]
          );

          if (insertResult.rowCount > 0) {
            console.log(`✅ INSERT SUCCESS: ID=${activity.id}, User=${user.name}, Rows Inserted/Updated=${insertResult.rowCount}`);
          } else {
            console.log(`⚠️ INSERT FAILED (No Rows Affected): ID=${activity.id}, User=${user.name}`);
          }
        } catch (dbError) {
          console.error(`❌ DATABASE ERROR: ID=${activity.id}, User=${user.name}, Error=${dbError.message}`);
        }
      }

      allActivities = allActivities.concat(activities);
      hasMoreActivities = activities.length === 30;
      page++;
    } catch (error) {
      console.error(`Error fetching activities for ${user.name}:`, error.message);
      hasMoreActivities = false;
    }
  }

  console.log(`Fetched ${allActivities.length} activities for ${user.name}.`);
  return allActivities;
};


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
          const previousEndDate = new Date('2025-01-11').getTime() / 1000;
          const currentStartDate = new Date('2025-01-12').getTime() / 1000;
          const currentDate = Date.now() / 1000;

          const previousActivities = await fetchAndCacheActivities(user, previousStartDate, previousEndDate);
          const currentActivities = await fetchAndCacheActivities(user, currentStartDate, currentDate);

          return { name: user.name, previousActivities, currentActivities };
        } catch (error) {
          console.error(`Error fetching activities for ${user.name}:`, error.message);
          return { name: user.name, previousActivities: [], currentActivities: [] };
        }
      })
    );

    console.log("Data sent to UI:", authorizedUsers);  // ✅ Debugging output
    res.render('index', { authorizedUsers });
    
  } catch (error) {
    console.error('Error fetching authorized users:', error);
    res.status(500).send('Error fetching authorized users');
  }
});

app.get('/test-strava', async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT name, access_token FROM authorized_users WHERE name = 'Gabriel Beal'"
    );

    if (result.rows.length === 0) {
      console.log("No user found for Gabriel Beal.");
      return res.status(404).send("User not found.");
    }

    const user = result.rows[0];
    const startDate = 1705017600; // January 12, 2025 (UTC)
    const apiUrl = `https://www.strava.com/api/v3/athlete/activities?after=${startDate}`;

    console.log(`Fetching activities for ${user.name}...`);
    console.log(`Request URL: ${apiUrl}`);
    console.log(`Authorization: Bearer ${user.access_token}`);

    const response = await axios.get(apiUrl, {
      headers: { Authorization: `Bearer ${user.access_token}` }
    });

    console.log(`API Response Status: ${response.status}`);
    console.log(`API Response Data (first 2 activities):`, response.data.slice(0, 2));

    res.json(response.data);
  } catch (error) {
    console.error(`Error fetching activities: ${error.response?.data || error.message}`);
    res.status(500).send("Error fetching activities");
  }
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
