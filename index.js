const express = require('express');
const axios = require('axios');
const app = express();

// Set up EJS as the view engine
app.set('view engine', 'ejs');

// Serve static files from the "public" folder
app.use(express.static('public'));

// Home page route
app.get('/', (req, res) => {
  res.render('index');
});

// OAuth callback route
app.get('/exchange_token', async (req, res) => {
  const code = req.query.code;

  try {
    const response = await axios.post('https://www.strava.com/oauth/token', {
      client_id: '136705', // Replace with your Strava client ID
      client_secret: 'd8bb19bd5533a9362cdf222d0b8cfd1e11786c88', // Replace with your Strava client secret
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

// Start the server on port 3000
app.listen(3000, () => {
  console.log('Server started on http://localhost:3000');
});
