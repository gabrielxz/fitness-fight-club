const express = require('express');
const axios = require('axios');
const app = express();

// Use the Heroku-assigned port, or 3000 locally
const PORT = process.env.PORT || 3000;

// Set up EJS as the view engine
app.set('view engine', 'ejs');

// Serve static files from the "public" folder
app.use(express.static('public'));

// Home page route
app.get('/', (req, res) => {
  // Render the index.ejs file
  res.render('index');
});

// OAuth callback route
app.get('/exchange_token', async (req, res) => {
  const code = req.query.code;

  try {
    const response = await axios.post('https://www.strava.com/oauth/token', {
      client_id: process.env.CLIENT_ID || '136705', // Use env variables for safety
      client_secret: process.env.CLIENT_SECRET || 'd8bb19bd5533a9362cdf222d0b8cfd1e11786c88', // Use env variables
      code: code,
      grant_type: 'authorization_code'
    });

    const accessToken = response.data.access_token;

    // Save access token in a database or session (simplified for now)
    res.send('Authorization successful! Access token received.');
  } catch (error) {
    console.error(error);
    res.status(500).send('Error exchanging token');
  }
});

// Start the server on the specified port
app.listen(PORT, () => {
  console.log(`Server started on http://localhost:${PORT}`);
});
