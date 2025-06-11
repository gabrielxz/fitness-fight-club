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
    console.error("❌ Error connecting to database:", err);
  } else {
    console.log("✅ Database connected:", res.rows[0]);
  }
});

// Fetch and cache activities with separate behavior for previous and current periods
const fetchAndCacheActivities = async (user, startDate, endDate, isCurrentPeriod = false) => {
  try {
    // For non-current period data, check if cached data is fresh.
    if (!isCurrentPeriod) {
      const fiveMinutesAgo = Date.now() / 1000 - 300; // 5 minutes ago

      // Check last update time for the user
      const result = await pool.query(
        "SELECT last_updated FROM authorized_users WHERE name = $1",
        [user.name]
      );
      const lastUpdated = result.rows[0]?.last_updated
        ? new Date(result.rows[0].last_updated).getTime() / 1000
        : 0;

      if (user.name === "Gabriel Beal") {
        console.log(
          `🔍 Checking last_updated for ${user.name}: ${lastUpdated}, Five minutes ago: ${fiveMinutesAgo}`
        );
      }

      // If the last update was within the last 5 minutes, return cached data
      if (lastUpdated >= fiveMinutesAgo) {
        if (user.name === "Gabriel Beal") {
          console.log(`🟢 Using cached data for ${user.name}.`);
        }
        const activitiesResult = await pool.query(
          "SELECT moving_time, start_date FROM user_activities WHERE user_name = $1 AND start_date >= $2 AND start_date <= $3",
          [
            user.name,
            new Date(startDate * 1000).toISOString(),
            new Date(endDate * 1000).toISOString(),
          ]
        );
        if (user.name === "Gabriel Beal") {
          console.log(
            `🔍 Retrieved ${activitiesResult.rows.length} cached activities for ${user.name}`
          );
        }
        return activitiesResult.rows;
      }
    }

    // For current period or stale cache, fetch fresh data from Strava
    if (user.name === "Gabriel Beal") {
      console.log(`🔄 Fetching fresh data for ${user.name}.`);
    }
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
      allActivities = allActivities.concat(activities);
      hasMore = activities.length === 30;
      page++;
    }

    if (user.name === "Gabriel Beal") {
      console.log(`✅ Fetched ${allActivities.length} activities for ${user.name}`);
    }

    // Insert or update each activity in the database
    for (const activity of allActivities) {
      const activityStart = new Date(activity.start_date).toISOString();
      try {
        await pool.query(
          `INSERT INTO user_activities (user_name, activity_id, start_date, moving_time) 
           VALUES ($1, $2, $3, $4) 
           ON CONFLICT (activity_id) DO UPDATE 
           SET start_date = EXCLUDED.start_date, moving_time = EXCLUDED.moving_time`,
          [user.name, activity.id, activityStart, activity.moving_time]
        );
        if (user.name === "Gabriel Beal") {
          console.log(`✅ Inserted/Updated activity ${activity.id} for ${user.name}`);
        }
      } catch (dbError) {
        if (user.name === "Gabriel Beal") {
          console.error(
            `❌ Error inserting/updating activity ${activity.id} for ${user.name}:`,
            dbError.message
          );
        }
      }
    }

    if (user.name === "Gabriel Beal") {
      console.log(`✅ Fetched and inserted ${allActivities.length} activities for ${user.name}`);
    }

    // Update last_updated timestamp only for non-current period queries
    if (!isCurrentPeriod) {
      await pool.query(
        "UPDATE authorized_users SET last_updated = NOW() WHERE name = $1",
        [user.name]
      );
      if (user.name === "Gabriel Beal") {
        console.log(`✅ Updated last_updated for ${user.name} to NOW()`);
      }
    }

    return allActivities;
  } catch (error) {
    if (user.name === "Gabriel Beal") {
      console.error(`❌ Error fetching activities for ${user.name}:`, error.message);
    }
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

          // Refresh access token if expired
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

          // Define time ranges
          const previousStartDate = new Date("2024-10-07").getTime() / 1000;
          const previousEndDate = new Date("2025-01-11").getTime() / 1000;
          const currentStartDate = new Date("2025-01-20").getTime() / 1000;
          const currentDate = Date.now() / 1000;

          if (user.name === "Gabriel Beal") {
            console.log(
              `🚀 Calling fetchAndCacheActivities for ${user.name} - Previous Period: ${previousStartDate} to ${previousEndDate}`
            );
            console.log(
              `🚀 Calling fetchAndCacheActivities for ${user.name} - Current Period: ${currentStartDate} to ${currentDate}`
            );
          }

          // Use caching for previous period; always fetch for the current period
          const previousActivities = await fetchAndCacheActivities(
            user,
            previousStartDate,
            previousEndDate,
            false
          );
          const currentActivities = await fetchAndCacheActivities(
            user,
            currentStartDate,
            currentDate,
            true
          );

          const calculateWeeks = (startDate, endDate) =>
            (endDate - startDate) / (7 * 24 * 60 * 60);

          const previousWeeksElapsed = calculateWeeks(previousStartDate, previousEndDate);
          const currentWeeksElapsed = calculateWeeks(currentStartDate, currentDate);

          const calculateAverage = (activities, weeks) =>
            weeks > 0 && activities.length > 0
              ? (activities.reduce((sum, act) => sum + act.moving_time, 0) / 3600 / weeks).toFixed(2)
              : "0.00";

          return {
            name: user.name,
            previousAverage: calculateAverage(previousActivities, previousWeeksElapsed),
            currentAverage: calculateAverage(currentActivities, currentWeeksElapsed),
          };
        } catch (error) {
          if (user.name === "Gabriel Beal") {
            console.error(`❌ Error processing user ${user.name}:`, error.message);
          }
          return { name: user.name, previousAverage: "0.00", currentAverage: "0.00" };
        }
      })
    );

    if (authorizedUsers.some((user) => user.name === "Gabriel Beal")) {
      console.log("📊 Final authorizedUsers object:", JSON.stringify(authorizedUsers, null, 2));
    }

    res.render("index", { authorizedUsers });
  } catch (error) {
    console.error("❌ Error fetching authorized users:", error);
    res.status(500).send("Error fetching authorized users");
  }
});

// Handle Strava OAuth exchange_token route
app.get("/exchange_token", async (req, res) => {
  const code = req.query.code;
  if (!code) return res.status(400).send("Missing authorization code.");

  try {
    const response = await axios.post("https://www.strava.com/oauth/token", {
      client_id: process.env.CLIENT_ID,
      client_secret: process.env.CLIENT_SECRET,
      code,
      grant_type: "authorization_code",
      redirect_uri: process.env.REDIRECT_URI // MUST match Heroku config and link
    });

    const { access_token, refresh_token, expires_at, athlete } = response.data;
    const userName = `${athlete.firstname} ${athlete.lastname}`;

    await pool.query(
      `INSERT INTO authorized_users (name, access_token, refresh_token, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (name) DO UPDATE
       SET access_token = $2, refresh_token = $3, expires_at = $4`,
      [userName, access_token, refresh_token, expires_at]
    );

    res.redirect("/");
  } catch (err) {
    console.error("❌ Strava token exchange error:", err.response?.data || err.message);
    res.status(500).send("Authorization failed.");
  }
});



// Start the server
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
