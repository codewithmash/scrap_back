const express = require('express');
const app = express();
const cors = require('cors');
const authRoutes = require('./routes/auth');
const userRoutes  = require('./routes/user_routes');
const scrapRoutes = require('./routes/scraproutes');
const enquiries = require("./routes/enquiries")
const adminRoutes  =  require("./routes/admin/dashboardRoutes");
const blogs = require("./routes/admin/blogs")
const zones =  require("./routes/admin/zones");
const settings = require("./routes/admin/settings")
const admin  = require("./firebase");
const partner = require('./routes/partner/dashboardRoutes')
const orders = require("./routes/admin/orders")
const faqRoutes = require('./routes/faq');

app.use(cors());
app.use(express.json());


app.use('/api', authRoutes);
app.use('/userapi',userRoutes);
app.use('/scraps', scrapRoutes);
app.use('/enquiries',enquiries);
app.use('/admin',adminRoutes);
app.use('/zones',zones);
app.use('/blogs',blogs)
app.use('/settings',settings);
app.use('/partner',partner)
app.use('/orders',orders)
app.use('/faqs', faqRoutes)




const db = admin.firestore();
app.get('/api/total-scrapped', async (req, res) => {
  try {
    const usersRef = db.collection('users');
    const snapshot = await usersRef.get();
    
    let totalScrappedSum = 0;
    
    snapshot.forEach(doc => {
      const userData = doc.data();
      totalScrappedSum += userData.totalScrapped || 0;
    });

    res.status(200).json({ success: true, totalScrappedSum });
  } catch (error) {
    console.error("Error fetching totalScrapped sum:", error);
    res.status(500).json({ success: false, error: "Failed to calculate sum" });
  }
});


app.get('/', (req, res) => res.send('Hello from server'));
const PORT = 3007;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
