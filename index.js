// Import required modules
const express = require("express");
const axios = require("axios");
const { Pool } = require("pg");

// Initialize Express app
const app = express();
app.set("view engine", "ejs");
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;

// Configure database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

// Test database connection
pool.query("SELECT NOW()", (err, res) => {
  if (err) {
    console.error("Error connecting to database:", err);
  } else {
    console.log("✅ Database connected:", res.rows[0]);
  }
});

// Fetch and cache activities
const fetchAndCacheActivities = async (user, startDate, endDate) => {
  try {
    const fiveMinutesAgo = Date.now() / 1000 - 300; // 5 minutes ago

    // Check last update time for the user
    const result = await pool.query(
      "SELECT last_updated FROM authorized_users WHERE name = $1",
      [user.name]
    );
    const lastUpdated = result.rows[0]?.last_updated
      ? new Date(result.rows[0].last_updated).getTime() / 1000
      : 0;

      console.log(`🔍 Checking last_updated for ${user.name}: ${lastUpdated}, Five minutes ago: ${fiveMinutesAgo}`);


    // If the last update was within the last 5 minutes, return cached data
    if (lastUpdated >= fiveMinutesAgo) {
      console.log(`🟢 Using cached data for ${user.name}.`);
      const activitiesResult = await pool.query(
        "SELECT moving_time, start_date FROM user_activities WHERE user_name = $1 AND start_date >= $2 AND start_date <= $3",
        [
          user.name,
          new Date(startDate * 1000).toISOString(),
          new Date(endDate * 1000).toISOString(),
        ]
      );
      return activitiesResult.rows;
    }

    console.log(`🔄 Fetching fresh data for ${user.name}.`);
    let allActivities = [];
    let page = 1;
    let hasMore = true;

    while (hasMore) {
      const response = await axios.get(
        "https://www.strava.com/api/v3/athlete/activities",
        {
          headers: { Authorization: `Bearer ${user.access_token}` },
          params: { after: startDate, before: endDate, page, per_page: 30 },
        }
      );

      const activities = response.data;
      for (const activity of activities) {
        const activityStart = new Date(activity.start_date).toISOString();
        await pool.query(
          `INSERT INTO user_activities (user_name, activity_id, start_date, moving_time) 
           VALUES ($1, $2, $3, $4) 
           ON CONFLICT (activity_id) DO UPDATE 
           SET start_date = EXCLUDED.start_date, moving_time = EXCLUDED.moving_time`,
          [user.name, activity.id, activityStart, activity.moving_time]
        );

        await pool.query(
          `UPDATE authorized_users 
           SET last_updated = NOW() 
           WHERE name = $1`,
          [user.name]
        );
        console.log(`✅ Updated last_updated for ${user.name} to NOW()`);
        
      }

      allActivities = allActivities.concat(activities);
      hasMore = activities.length === 30;
      page++;
    }

    // Update last_updated timestamp in authorized_users
    await pool.query(
      "UPDATE authorized_users SET last_updated = NOW() WHERE name = $1",
      [user.name]
    );

    return allActivities;
  } catch (error) {
    console.error(`❌ Error fetching activities for ${user.name}:`, error.message);
    return [];
  }
};

// Define the main route
app.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT DISTINCT name, access_token, refresh_token, expires_at FROM authorized_users"
    );
    const authorizedUsers = await Promise.all(
      result.rows.map(async (user) => {
        try {
          user.name = user.name.trim();

          if (user.expires_at < Date.now() / 1000) {
            const refreshResponse = await axios.post(
              "https://www.strava.com/oauth/token",
              {
                client_id: process.env.CLIENT_ID,
                client_secret: process.env.CLIENT_SECRET,
                grant_type: "refresh_token",
                refresh_token: user.refresh_token,
              }
            );

            user.access_token = refreshResponse.data.access_token;
            user.refresh_token = refreshResponse.data.refresh_token;
            user.expires_at = refreshResponse.data.expires_at;

            await pool.query(
              "UPDATE authorized_users SET access_token = $1, refresh_token = $2, expires_at = $3 WHERE name = $4",
              [user.access_token, user.refresh_token, user.expires_at, user.name]
            );
          }

          const previousStartDate = new Date("2024-10-07").getTime() / 1000;
          const previousEndDate = new Date("2025-01-11").getTime() / 1000;
          const currentStartDate = new Date("2025-01-20").getTime() / 1000;
          const currentDate = Date.now() / 1000;

          console.log(`🚀 Calling fetchAndCacheActivities for ${user.name} - Previous Period`);
          const previousActivities = await fetchAndCacheActivities(user, previousStartDate, previousEndDate);
          
          console.log(`🚀 Calling fetchAndCacheActivities for ${user.name} - Current Period`);
          const currentActivities = await fetchAndCacheActivities(user, currentStartDate, currentDate);
          

          const calculateWeeks = (startDate, endDate) => {
            const millisecondsPerWeek = 7 * 24 * 60 * 60 * 1000;
            return (endDate - startDate) / millisecondsPerWeek;
          };

          const previousWeeksElapsed = Math.ceil(
            (previousEndDate - previousStartDate) / (7 * 24 * 60 * 60)
          );
          const currentWeeksElapsed = calculateWeeks(
            currentStartDate * 1000,
            currentDate * 1000
          );

          const calculateAverage = (activities, weeks) => {
            if (weeks <= 0 || activities.length === 0) return "0.00";
            const totalDurationHours =
              activities.reduce((sum, act) => sum + act.moving_time, 0) / 3600;
            return (totalDurationHours / weeks).toFixed(2);
          };

          const previousAverage = calculateAverage(
            previousActivities,
            previousWeeksElapsed
          );
          const currentAverage = calculateAverage(
            currentActivities,
            currentWeeksElapsed
          );

          return {
            name: user.name,
            previousAverage: previousAverage || "0.00",
            currentAverage: currentAverage || "0.00",
          };
        } catch (error) {
          console.error(
            `❌ Error processing user ${user.name}:`,
            error.message
          );
          return { name: user.name, previousAverage: "0.00", currentAverage: "0.00" };
        }
      })
    );

    console.log("📊 Final authorizedUsers object:", JSON.stringify(authorizedUsers, null, 2));

    res.render("index", { authorizedUsers });
  } catch (error) {
    console.error("❌ Error fetching authorized users:", error);
    res.status(500).send("Error fetching authorized users");
  }
});

// Start the server
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
