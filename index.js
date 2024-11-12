const express = require('express');
const axios = require('axios');
const { Pool } = require('pg');
const app = express();

// Use the Heroku-assigned port, or 3000 locally
const PORT = process.env.PORT || 3000;

// Set up EJS as the view engine
app.set('view engine', 'ejs');

// Serve static files from the "public" folder
app.use(express.static('public'));

// Create a new Pool instance to connect to the database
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

// Home page route
app.get('/', async (req, res) => {
  try {
    const result = await pool.query('SELECT DISTINCT name, access_token, refresh_token, expires_at FROM authorized_users');
    const authorizedUsers = await Promise.all(result.rows.map(async (user) => {
        // Normalize spaces in name to prevent matching issues
  user.name = user.name.replace(/\s+/g, ' ').trim();
      try {
        // Check if the access token is expired
        if (user.expires_at < Date.now() / 1000) {
          // Refresh the access token
          const refreshResponse = await axios.post('https://www.strava.com/oauth/token', {
            client_id: process.env.CLIENT_ID,
            client_secret: process.env.CLIENT_SECRET,
            grant_type: 'refresh_token',
            refresh_token: user.refresh_token
          });

          user.access_token = refreshResponse.data.access_token;
          user.refresh_token = refreshResponse.data.refresh_token;
          user.expires_at = refreshResponse.data.expires_at;

          // Update the database with the new tokens
          const updateQuery = 'UPDATE authorized_users SET access_token = $1, refresh_token = $2, expires_at = $3 WHERE name = $4';
          await pool.query(updateQuery, [user.access_token, user.refresh_token, user.expires_at, user.name]);
          console.log(`Token refreshed for ${user.name}`);
        }

        // Retrieve activity data
        const activitiesResponse = await axios.get('https://www.strava.com/api/v3/athlete/activities', {
          headers: {
            Authorization: `Bearer ${user.access_token}`
          },
          params: {
            after: new Date('2024-10-07').getTime() / 1000
          }
        });

        console.log(`Activities retrieved for ${user.name}: Count - ${activitiesResponse.data.length}`);
        const totalDuration = activitiesResponse.data.reduce((sum, activity) => sum + activity.moving_time, 0);
        return { name: user.name, totalDuration: (totalDuration / 3600).toFixed(2) }; // Total duration in hours
      } catch (error) {
        if (error.response && error.response.data && error.response.data.errors) {
          const errorCode = error.response.data.errors[0].code;
          if (errorCode === 'invalid' && error.response.data.errors[0].field === 'refresh_token') {
            console.error(`Refresh token invalid for user ${user.name}. User needs to reauthorize.`);
          } else {
            console.error(`Error fetching activities for user ${user.name}:`, error.response.data);
          }
        } else {
          console.error(`Error fetching activities for user ${user.name}:`, error.message);
        }
        return { name: user.name, totalDuration: '0' }; // Set to 0 if there is an error
      }
    }));

    console.log("Authorized users:", authorizedUsers);

    // Define teams and their members
    const teams = [
      { name: 'Amy & Anahita', members: ['Amy Greene', 'Anahita Modaresi'] },
      { name: 'Carrie & Ami', members: ['Carri Hilliard', 'Ami Ballo'] },
      { name: 'Brian & Daniel', members: ['Brian Clonaris', 'Daniel Perlmutter'] },
      { name: 'Shirin & Richard', members: ['Shirin Modaresi', 'Richard Harris'] },
      { name: 'Fred', members: ['Onsilius Nobloc'] },
      { name: 'Barbara & Gabriel', members: ['Gabriel Beal', 'Barbara Brock'] },
      { name: 'Samantha & Keanu', members: ['Samantha Perlmutter'] }
    ];

    const teamTotals = teams.map(team => {
      console.log(`Processing team: ${team.name}, members: ${team.members}`);
      const totalDuration = team.members.reduce((sum, memberName) => {
        // Normalize spaces in team member names to match with authorizedUsers
        memberName = memberName.replace(/\s+/g, ' ').trim();
        const member = authorizedUsers.find(user => user.name === memberName);
        if (member) {
          console.log(`Adding ${member.totalDuration} hours for ${member.name} to team ${team.name}`);
        } else {
          console.warn(`Member ${memberName} not found in authorized users`);
        }
        return sum + (member ? parseFloat(member.totalDuration) : 0);
      }, 0);
      return { name: team.name, totalDuration: totalDuration.toFixed(2) };
    }).sort((a, b) => b.totalDuration - a.totalDuration);

    console.log("Calculated team totals:", teamTotals);

    res.render('index', { teamTotals, authorizedUsers });
  } catch (error) {
    console.error('Error fetching authorized users:', error);
    res.status(500).send('Error fetching authorized users');
  }
});

// OAuth callback route
app.get('/exchange_token', async (req, res) => {
  const code = req.query.code;

  try {
    const response = await axios.post('https://www.strava.com/oauth/token', {
      client_id: process.env.CLIENT_ID,
      client_secret: process.env.CLIENT_SECRET,
      code: code,
      grant_type: 'authorization_code'
    });

    const accessToken = response.data.access_token;
    const refreshToken = response.data.refresh_token; // Get refresh token
    const expiresAt = response.data.expires_at; // Expiry time in Unix timestamp
    const userName = `${response.data.athlete.firstname} ${response.data.athlete.lastname}`;

    // Store user data in the database
    const checkUserQuery = 'SELECT * FROM authorized_users WHERE name = $1';
    const checkUserResult = await pool.query(checkUserQuery, [userName]);

    if (checkUserResult.rows.length === 0) {
      const insertQuery = 'INSERT INTO authorized_users (name, access_token, refresh_token, expires_at) VALUES ($1, $2, $3, $4)';
      await pool.query(insertQuery, [userName, accessToken, refreshToken, expiresAt]);
    } else {
      const updateQuery = 'UPDATE authorized_users SET access_token = $1, refresh_token = $2, expires_at = $3 WHERE name = $4';
      await pool.query(updateQuery, [accessToken, refreshToken, expiresAt, userName]);
    }

    res.redirect('/?success=true');
  } catch (error) {
    console.error('Error exchanging token:', error);
    res.status(500).send('Error exchanging token');
  }
});

// Start the server on the specified port
app.listen(PORT, () => {
  console.log(`Server started on http://localhost:${PORT}`);
});
