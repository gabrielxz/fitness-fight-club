// Import required modules
const express = require("express");
const axios = require("axios");
const { Pool } = require("pg");
const app = express();
app.set("view engine", "ejs");
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

pool.query("SELECT NOW()", (err, res) => {
  if (err) console.error("❌ Error connecting to database:", err);
  else console.log("✅ Database connected:", res.rows[0]);
});

function getWeekStart(date) {
  const d = new Date(date);
  const day = d.getUTCDay();
  const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
  d.setUTCDate(diff);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString().split("T")[0];
}

async function evaluateBadges(userName, weekStart, activities) {
  const earnedBadges = [];
  const activityTypes = new Set();
  let totalYogaMinutes = 0;
  let post9PM = false;
  let pre630AM = false;
  let longWorkout = false;
  let streakDays = new Set();
  let longWalkMiles = 0;
  let longBikeMiles = 0;
  let lunchBreaks = 0;
  let liftingWorkouts = 0;
  let totalHours = 0;
  let hasPhoto = false;
  let longestRunMiles = 0;
  let powerHourAchieved = false;
  const teamSports = new Set([
    "Badminton", "Squash", "Racquetball",
    "Soccer", "Basketball", "Tennis", "Golf"
  ]);
  const teamSportsPlayed = new Set();

  const dailyCounts = {};

  for (const activity of activities) {
    const localStart = new Date(activity.start_date_local);
    const dateKey = localStart.toISOString().split("T")[0];
    const hour = localStart.getHours();
    const minutes = localStart.getMinutes();
    const distanceMiles = (activity.distance || 0) / 1609.34;
    const durationMin = activity.moving_time / 60;
    const durationHrs = activity.moving_time / 3600;
    const calories = activity.calories || 0;
    //const kJ = activity.kilojoules || (activity.calories ? activity.calories * 4.184 : 0);

    // temp logging
    /*
    if (userName === "Gabriel Beal") {
      console.log(`📸 ${activity.name} (${activity.id}) photo count:`, activity.total_photo_count, "photos object:", activity.photos);
    }

    if (userName === "Samantha Perlmutter") {
      console.log("🏋️‍♀️ Activity:", activity.name, "| Type:", activity.type, "| Duration (sec):", activity.moving_time);
    }
    
    if (userName === "Gabriel Beal" && activities.length > 0) {
      const sortedActivities = [...activities].sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
      const mostRecent = sortedActivities[0];
      console.log("🔥 Most recent workout for Gabriel Beal:");
      console.log("Name:", mostRecent.name);
      console.log("Start Time:", mostRecent.start_date_local);
      console.log("Calories:", mostRecent.calories);
      console.log("Kilojoules:", mostRecent.kilojoules);
    }
*/
    dailyCounts[dateKey] = (dailyCounts[dateKey] || 0) + 1;

    activityTypes.add(activity.type);
    totalHours += durationHrs;

    if (activity.type.toLowerCase().includes("yoga")) totalYogaMinutes += durationMin;
    if (hour >= 21) post9PM = true;
    if (hour < 6 || (hour === 6 && minutes < 30)) pre630AM = true;
    if (activity.moving_time >= 7200) longWorkout = true;

    streakDays.add(dateKey);

    if (activity.type === "Walk") longWalkMiles += distanceMiles;
    if (activity.type === "Ride") longBikeMiles += distanceMiles;
    if (activity.type === "Run" && distanceMiles > longestRunMiles) longestRunMiles = distanceMiles;

    if (["WeightTraining", "Crossfit"].includes(activity.type)) liftingWorkouts++;
    if (teamSports.has(activity.type)) teamSportsPlayed.add(activity.type);

    if ((hour === 11 && minutes >= 30) || (hour === 12) || (hour === 13 && minutes <= 30)) {
      lunchBreaks++;
    }

    if (calories >= 600 && durationMin >= 15) {
      powerHourAchieved = true;
    
      // TEMP LOGGING
      console.log(`⚡ Power Hour triggered by ${userName}`);
      console.log(`  - Activity: ${activity.name}`);
      console.log(`  - Duration: ${durationMin.toFixed(1)} min`);
      console.log(`  - Calories: ${calories}`);
    }

    if ((activity.total_photo_count || 0) > 0) hasPhoto = true;
  }


  if (Object.values(dailyCounts).some(count => count >= 3)) earnedBadges.push("Triple Dip");
  if (activities.some(a => a.total_elevation_gain > 600)) earnedBadges.push("Mountain Goat");
  if (longWorkout) earnedBadges.push("Endurance Beast");
  if (post9PM) earnedBadges.push("Moonlight Mover");
  if (pre630AM) earnedBadges.push("Sunrise Sprinter");
  if (streakDays.size >= 7) earnedBadges.push("Streak Master");
  if (activityTypes.size >= 4) earnedBadges.push("Cross-Trainer");
  if (activities.some(a => {
    const mph = (a.distance / (a.moving_time || 1)) * 2.23694;
    return mph >= 15 && a.moving_time >= 900; // 900 seconds = 15 min
  })) earnedBadges.push("Speed Demon");
  if (activities.some(a => (a.distance || 0) > 16093.4)) earnedBadges.push("Globetrotter");
  if (powerHourAchieved) earnedBadges.push("Power Hour");
  if (totalYogaMinutes >= 60) earnedBadges.push("Zen Master");
  if (longWalkMiles >= 20) earnedBadges.push("High Mileage Walker");
  if (longBikeMiles >= 60) earnedBadges.push("Quadzilla");
  if (longestRunMiles >= 13) earnedBadges.push("Half Marathon");
  if (liftingWorkouts >= 3) earnedBadges.push("Meathead");
  if (teamSportsPlayed.size >= 2) earnedBadges.push("Pickup Pro");
  if (hasPhoto) earnedBadges.push("Photo Finish");
  if (lunchBreaks >= 3) earnedBadges.push("Lunch Break Legend");
  if (totalHours >= 15) earnedBadges.push("Those extras don't count, but...");

  for (const badge of earnedBadges) {
    await pool.query(
      `INSERT INTO user_badges (user_name, badge_name)
       VALUES ($1, $2)
       ON CONFLICT (user_name, badge_name) DO NOTHING`,
      [userName, badge]
    );
  }

  // 👑 Badge Master Logic
  const masterCheck = await pool.query(
    `SELECT 1 FROM user_badges WHERE badge_name = 'Badge Master' LIMIT 1`
  );

  if (masterCheck.rowCount === 0) {
    const userBadgeCount = await pool.query(
      `SELECT COUNT(*) FROM user_badges WHERE user_name = $1`,
      [userName]
    );

    if (parseInt(userBadgeCount.rows[0].count) >= 10) {
      await pool.query(
        `INSERT INTO user_badges (user_name, badge_name)
         VALUES ($1, $2)
         ON CONFLICT (user_name, badge_name) DO NOTHING`,
        [userName, "Badge Master"]
      );
    }
  }
}


async function syncWeeklyPoints() {
  const usersResult = await pool.query("SELECT name, access_token, refresh_token, expires_at FROM authorized_users");
  const users = usersResult.rows;
  const now = Date.now();

  for (const user of users) {
    // 🔁 Refresh access token if expired
    if (user.expires_at < Math.floor(now / 1000)) {
      try {
        const refreshResponse = await axios.post("https://www.strava.com/oauth/token", {
          client_id: process.env.CLIENT_ID,
          client_secret: process.env.CLIENT_SECRET,
          grant_type: "refresh_token",
          refresh_token: user.refresh_token,
        });

        user.access_token = refreshResponse.data.access_token;
        user.refresh_token = refreshResponse.data.refresh_token;
        user.expires_at = refreshResponse.data.expires_at;

        await pool.query(
          `UPDATE authorized_users SET access_token = $1, refresh_token = $2, expires_at = $3 WHERE name = $4`,
          [user.access_token, user.refresh_token, user.expires_at, user.name]
        );
        console.log(`🔁 Refreshed access token for ${user.name}`);
      } catch (err) {
        console.error(`❌ Failed to refresh token for ${user.name}:`, err.message);
        continue; // Skip user if we can't refresh their token
      }
    }

    const localNow = now - (4 * 60 * 60 * 1000); // Adjust for Eastern Time (UTC-4)
const weekStart = getWeekStart(localNow);
    const weekStartUnix = Math.floor(new Date(weekStart).getTime() / 1000);
    const nowUnix = Math.floor(now / 1000);

    let allActivities = [];
    let page = 1;
    let hasMore = true;

    try {
      while (hasMore) {
        const response = await axios.get("https://www.strava.com/api/v3/athlete/activities", {
          headers: { Authorization: `Bearer ${user.access_token}` },
          params: { after: weekStartUnix, before: nowUnix, page, per_page: 30 },
        });
    
        const shallowActivities = response.data;
        hasMore = shallowActivities.length === 30;
        page++;
    
        for (const act of shallowActivities) {
          try {
            const detailResponse = await axios.get(`https://www.strava.com/api/v3/activities/${act.id}`, {
              headers: { Authorization: `Bearer ${user.access_token}` }
            });
            allActivities.push(detailResponse.data);
          } catch (err) {
            if (err.response?.status === 429) {
              console.error(`🚫 Rate limit hit when fetching activity details for ${user.name} (activity ID: ${act.id})`);
              throw err; // Re-throw to exit outer loop and continue to next user
            } else {
              console.warn(`⚠️ Failed to fetch details for activity ${act.id}:`, err.message);
              allActivities.push(act); // fallback to shallow activity
            }
          }
        }
      }
    } catch (err) {
      if (err.response?.status === 429) {
        console.error(`🚫 Rate limit exceeded for ${user.name}. Skipping user for now.`);
      } else {
        console.error(`❌ Unexpected error fetching activities for ${user.name}:`, err.message);
      }
      continue; // skip to next user
    }
    

    const totalSeconds = allActivities.reduce((sum, act) => sum + act.moving_time, 0);
    const totalHours = Math.min(10, totalSeconds / 3600);

    await pool.query(
      `INSERT INTO user_points (user_name, week_start, points)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_name, week_start) DO UPDATE
       SET points = $3, updated_at = NOW()`,
      [user.name, weekStart, totalHours]
    );

    console.log(`🕒 ${user.name} has ${totalHours.toFixed(2)} hours logged this week.`);

    await evaluateBadges(user.name, weekStart, allActivities);
  }
}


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
      redirect_uri: process.env.REDIRECT_URI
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

// TEMPORARY TEST ROUTE
app.get("/test-sync", async (req, res) => {
  await syncWeeklyPoints();
  res.send("✅ Weekly points and badges synced.");
});

//Just to sync my info
app.get("/test-sync-me", async (req, res) => {
  const now = Date.now();
  const weekStart = getWeekStart(now);
  const weekStartUnix = Math.floor(new Date(weekStart).getTime() / 1000);
  const nowUnix = Math.floor(now / 1000);

  try {
    const result = await pool.query(
      "SELECT name, access_token, refresh_token, expires_at FROM authorized_users WHERE name = $1",
      ["Gabriel Beal"]
    );
    const user = result.rows[0];
    if (!user) return res.status(404).send("User not found");

    // Refresh token if needed
    if (user.expires_at < Math.floor(now / 1000)) {
      const refreshResponse = await axios.post("https://www.strava.com/oauth/token", {
        client_id: process.env.CLIENT_ID,
        client_secret: process.env.CLIENT_SECRET,
        grant_type: "refresh_token",
        refresh_token: user.refresh_token,
      });

      user.access_token = refreshResponse.data.access_token;
      user.refresh_token = refreshResponse.data.refresh_token;
      user.expires_at = refreshResponse.data.expires_at;

      await pool.query(
        `UPDATE authorized_users SET access_token = $1, refresh_token = $2, expires_at = $3 WHERE name = $4`,
        [user.access_token, user.refresh_token, user.expires_at, user.name]
      );

      console.log("🔁 Refreshed token for Gabriel Beal");
    }

    let allActivities = [];
    let page = 1;
    let hasMore = true;

    while (hasMore) {
      const response = await axios.get("https://www.strava.com/api/v3/athlete/activities", {
        headers: { Authorization: `Bearer ${user.access_token}` },
        params: { after: weekStartUnix, before: nowUnix, page, per_page: 30 },
      });

      const shallowActivities = response.data;
      hasMore = shallowActivities.length === 30;
      page++;

      for (const act of shallowActivities) {
        if (typeof act.calories === "undefined" && typeof act.kilojoules === "undefined") {
          try {
            const detailResponse = await axios.get(`https://www.strava.com/api/v3/activities/${act.id}`, {
              headers: { Authorization: `Bearer ${user.access_token}` }
            });
            allActivities.push(detailResponse.data);
          } catch (err) {
            console.warn(`⚠️ Failed to fetch details for activity ${act.id}:`, err.message);
            allActivities.push(act);
          }
        } else {
          allActivities.push(act);
        }
      }
    }

    const totalSeconds = allActivities.reduce((sum, act) => sum + act.moving_time, 0);
    const totalHours = Math.min(10, totalSeconds / 3600);

    await pool.query(
      `INSERT INTO user_points (user_name, week_start, points)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_name, week_start) DO UPDATE
       SET points = $3, updated_at = NOW()`,
      [user.name, weekStart, totalHours]
    );

    console.log(`🕒 ${user.name} has ${totalHours.toFixed(2)} hours logged this week.`);

    await evaluateBadges(user.name, weekStart, allActivities);

    res.send("✅ Synced just your data.");
  } catch (err) {
    console.error("❌ Error syncing Gabriel Beal only:", err.message);
    res.status(500).send("Something went wrong.");
  }
});


//TEST Badge Route
app.get("/test-badges", async (req, res) => {
  const userName = "Test User";
  const weekStart = getWeekStart(Date.now());

  const baseDate = new Date();
  baseDate.setUTCHours(13, 0, 0, 0); // Start at 1 PM UTC for mid-day workouts

  const makeActivity = (offsetHours, overrides = {}) => ({
    start_date_local: new Date(baseDate.getTime() + offsetHours * 3600 * 1000).toISOString(),
    moving_time: 3600,
    distance: 16093.5, // >10 miles
    type: "Run",
    total_elevation_gain: 600,
    kilojoules: 700,
    photos: { count: 1 },
    ...overrides
  });

  const activities = [
    // 3 workouts in one day
    makeActivity(0),
    makeActivity(2),
    makeActivity(4),

    // Moonlight Mover (after 9pm)
    makeActivity(9, { start_date_local: new Date(baseDate.setHours(21)).toISOString() }),

    // Sunrise Sprinter (before 6am)
    makeActivity(-8, { start_date_local: new Date(baseDate.setHours(5)).toISOString() }),

    // Yoga activity
    makeActivity(6, { type: "Yoga", moving_time: 3600 }),

    // Fast Ride
    makeActivity(7, {
      type: "Ride",
      moving_time: 1800, // 30 minutes
      distance: 8046.72, // 5 miles => 10 mph
    }),

    // Walks totaling 20+ miles
    makeActivity(10, { type: "Walk", distance: 16093.4 }),
    makeActivity(11, { type: "Walk", distance: 16093.4 }),

    // Bike 60+ miles
    makeActivity(12, { type: "Ride", distance: 96560 }),

    // Half Marathon
    makeActivity(13, { type: "Run", distance: 21097.5 }),

    // Weight training x3
    makeActivity(14, { type: "WeightTraining" }),
    makeActivity(15, { type: "Workout" }),
    makeActivity(16, { type: "Crossfit" }),

    // Two different team sports
    makeActivity(17, { type: "Soccer" }),
    makeActivity(18, { type: "Basketball" }),

    // Lunch Break workouts x3
    makeActivity(19, {
      start_date_local: new Date().setHours(11, 45, 0, 0),
    }),
    makeActivity(20, {
      start_date_local: new Date().setHours(12, 0, 0, 0),
    }),
    makeActivity(21, {
      start_date_local: new Date().setHours(13, 15, 0, 0),
    }),

    // Long workout (2+ hours)
    makeActivity(22, { moving_time: 7201 }),

    // Push past 15 hours
    makeActivity(23, { moving_time: 7200 }),
    makeActivity(24, { moving_time: 7200 }),
  ];

  // Clear previous badges and points
  await pool.query("DELETE FROM user_badges WHERE user_name = $1", [userName]);
  await pool.query("DELETE FROM user_points WHERE user_name = $1", [userName]);

  // Award points and evaluate badges
  const totalSeconds = activities.reduce((sum, act) => sum + act.moving_time, 0);
  const totalHours = Math.min(10, totalSeconds / 3600);

  await pool.query(
    `INSERT INTO user_points (user_name, week_start, points)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_name, week_start) DO UPDATE
     SET points = $3, updated_at = NOW()`,
    [userName, weekStart, totalHours]
  );

  await evaluateBadges(userName, weekStart, activities);

  res.send("✅ Test User added with all badges.");
});


// Leaderboard route
app.get("/", async (req, res) => {
  try {
    // 1. Aggregate total points per user across all weeks
    const pointsResult = await pool.query(
      `SELECT user_name, SUM(points) as points FROM user_points GROUP BY user_name`
    );
    
    // Get current weekStart
    const weekStart = getWeekStart(Date.now());
    
    // Pull current week's hours
    const thisWeekResult = await pool.query(
      `SELECT user_name, points as this_week_hours
       FROM user_points
       WHERE week_start = $1`,
      [weekStart]
    );
    
    const thisWeekMap = {};
    for (const row of thisWeekResult.rows) {
      thisWeekMap[row.user_name] = parseFloat(row.this_week_hours);
    }

    // 2. Count number of badges per user
    const badgeCountsResult = await pool.query(
      `SELECT user_name, COUNT(*) as badge_count FROM user_badges GROUP BY user_name`
    );

    // 3. Map badge names per user for display
    const badgeMapResult = await pool.query(
      `SELECT user_name, badge_name FROM user_badges`
    );

    const badgeMap = {};
    for (const row of badgeMapResult.rows) {
      if (!badgeMap[row.user_name]) badgeMap[row.user_name] = [];
      badgeMap[row.user_name].push(row.badge_name);
    }

    const badgeCounts = {};
    for (const row of badgeCountsResult.rows) {
      badgeCounts[row.user_name] = parseInt(row.badge_count);
    }

    // 4. Combine points + badges to generate final score
    const combinedUsers = pointsResult.rows.map((row) => {
      const badgeCount = badgeCounts[row.user_name] || 0;
      const badgePoints = badgeCount * 6;
      const totalScore = parseFloat(row.points) + badgePoints;
      return {
        user_name: row.user_name,
        points: parseFloat(row.points),
        badgePoints,
        totalScore,
        badges: badgeMap[row.user_name] || [],
        thisWeekHours: thisWeekMap[row.user_name] || 0
      };
    });

    // 5. Sort leaderboard by score
    combinedUsers.sort((a, b) => b.totalScore - a.totalScore);

    res.render("index", { authorizedUsers: combinedUsers });
  } catch (err) {
    console.error("❌ Error loading leaderboard:", err.message);
    res.status(500).send("Error loading leaderboard.");
  }
});



app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
