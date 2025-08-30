const express = require('express');
const router = express.Router();
const admin = require('../../firebase');
const db = admin.firestore();

router.post('/maxDeliveriesPerDaysettings', async (req, res) => {
  try {
    const { maxDeliveriesPerDay } = req.body;
    if (typeof maxDeliveriesPerDay !== 'number' || maxDeliveriesPerDay <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid maxDeliveriesPerDay' });
    }
    await db.collection('settings').doc('delivery').set({ maxDeliveriesPerDay });
    res.status(200).json({ success: true, message: 'Delivery settings updated' });
  } catch (error) {
    console.error('Error updating delivery settings:', error);
    res.status(500).json({ success: false, error: 'Failed to update delivery settings' });
  }
});

router.get('/maxDeliveriesPerDaysettings', async (req, res) => {
  try {
    const settingsRef = db.collection('settings').doc('delivery');
    const doc = await settingsRef.get();

    if (!doc.exists) {
      // Return default values if settings don't exist yet
      return res.status(200).json({ 
        success: true, 
        settings: { 
          maxDeliveriesPerDay: 10, // Default value
          updatedAt: null 
        } 
      });
    }

    res.status(200).json({ success: true, settings: doc.data() });
  } catch (error) {
    console.error('Error fetching delivery settings:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch delivery settings' });
  }
});

router.get('/available-dates', async (req, res) => {
  try {
    const settingsDoc = await db.collection('settings').doc('delivery').get();
    const maxDeliveriesPerDay = settingsDoc.exists ? settingsDoc.data().maxDeliveriesPerDay : 10;

    const ordersSnapshot = await db.collection('orders')
      .where('status', '==', 'scheduled')
      .get();

    const ordersCountByDate = {};
    ordersSnapshot.forEach(doc => {
      const order = doc.data();
      const date = order.pickupDate.split('T')[0];
      ordersCountByDate[date] = (ordersCountByDate[date] || 0) + 1;
    });

    const availableDates = [];
    const today = new Date();
    for (let i = 0; i < 30; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() + i);
      const dateString = date.toISOString().split('T')[0];
      if ((ordersCountByDate[dateString] || 0) < maxDeliveriesPerDay) {
        availableDates.push(dateString);
      }
    }

    res.status(200).json({ success: true, availableDates });
  } catch (error) {
    console.error('Error fetching available dates:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch available dates' });
  }
});


const fcm = admin.messaging();  
  router.post("/setNotificationSettings", async (req, res) => {
  const { message, frequencyDays } = req.body;

  try {
    await db.collection("notifications").doc("settings").set({
      message,
      frequencyDays,
      lastSent: admin.firestore.Timestamp.now(),
    }, { merge: true });

    res.status(200).send({ success: true, message: "Settings updated." });
  } catch (error) {
    res.status(500).send({ success: false, error: error.message });
  }
});


router.post("/sendNow", async (req, res) => {
  try {
    const doc = await db.collection("notifications").doc("settings").get();
    const { message } = doc.data();

    // Get all FCM tokens from users
    const tokensSnapshot = await db.collection("users").get();
    const tokens = tokensSnapshot.docs.map(doc => doc.data().fcm).filter(Boolean);

    if (tokens.length === 0) return res.status(200).send({ message: "No tokens found" });

    await fcm.sendMulticast({
      tokens,
      notification: {
        title: "Reminder",
        body: message,
      },
    });

    await db.collection("notifications").doc("settings").update({
      lastSent: admin.firestore.Timestamp.now(),
    });

    res.status(200).send({ success: true, message: "Notification sent to all users." });
  } catch (error) {
    res.status(500).send({ success: false, error: error.message });
  }
});


const { v4: uuidv4 } = require('uuid');

// Create a new banner
router.post('/banner', async (req, res) => {
    try {
        const { imageUrl, title, active } = req.body;
        if (!imageUrl || !title) {
            return res.status(400).json({ success: false, error: "imageUrl and title are required" });
        }

        const bannerId = uuidv4();
        const bannerData = {
            id: bannerId,
            imageUrl,
            title,
            active: active || false,
            createdAt: new Date()
        };

        await db.collection('banners').doc(bannerId).set(bannerData);
        res.status(201).json({ success: true, message: 'Banner created successfully', data: bannerData });
    } catch (error) {
        console.error("Error creating banner:", error);
        res.status(500).json({ success: false, error: "Failed to create banner" });
    }
});

// Get all banners
router.get('/banner', async (req, res) => {
    try {
        const snapshot = await db.collection('banners').get();
        const banners = [];
        snapshot.forEach(doc => {
            banners.push(doc.data());
        });
        res.status(200).json({ success: true, data: banners });
    } catch (error) {
        console.error("Error fetching banners:", error);
        res.status(500).json({ success: false, error: "Failed to fetch banners" });
    }
});



// Get all FAQs
router.get('/faq', async (req, res) => {
    try {
        const faqs = [];
        const snapshot = await db.collection('faqs').get();
        snapshot.forEach(doc => {
            faqs.push({
                id: doc.id,
                ...doc.data()
            });
        });
        res.status(200).json({ success: true, data: faqs });
    } catch (error) {
        console.error('Error getting FAQs:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch FAQs' });
    }
});

// Get single FAQ
router.get('/faq/:id', async (req, res) => {
    try {
        const doc = await db.collection('faqs').doc(req.params.id).get();
        if (!doc.exists) {
            return res.status(404).json({ success: false, error: 'FAQ not found' });
        }
        res.status(200).json({ success: true, data: { id: doc.id, ...doc.data() } });
    } catch (error) {
        console.error('Error getting FAQ:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch FAQ' });
    }
});

// Create new FAQ
router.post('/faq', async (req, res) => {
    try {
        const { question, answer, category, isActive = true } = req.body;

        if (!question || !answer) {
            return res.status(400).json({ success: false, error: 'Question and answer are required' });
        }

        const faqData = {
            question,
            answer,
            category: category || 'General',
            isActive: Boolean(isActive),
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        };

        const docRef = await db.collection('faqs').add(faqData);
        res.status(201).json({
            success: true,
            message: 'FAQ created successfully',
            data: { id: docRef.id, ...faqData }
        });
    } catch (error) {
        console.error('Error creating FAQ:', error);
        res.status(500).json({ success: false, error: 'Failed to create FAQ' });
    }
});

// Update FAQ
router.put('/faq/:id', async (req, res) => {
    try {
        const { question, answer, category, isActive } = req.body;
        const updateData = { updatedAt: admin.firestore.FieldValue.serverTimestamp() };

        if (question) updateData.question = question;
        if (answer) updateData.answer = answer;
        if (category) updateData.category = category;
        if (isActive !== undefined) updateData.isActive = Boolean(isActive);

        await db.collection('faqs').doc(req.params.id).update(updateData);

        const updatedDoc = await db.collection('faqs').doc(req.params.id).get();
        res.status(200).json({
            success: true,
            message: 'FAQ updated successfully',
            data: { id: updatedDoc.id, ...updatedDoc.data() }
        });
    } catch (error) {
        console.error('Error updating FAQ:', error);
        res.status(500).json({ success: false, error: 'Failed to update FAQ' });
    }
});

// Delete FAQ
router.delete('/faq/:id', async (req, res) => {
    try {
        await db.collection('faqs').doc(req.params.id).delete();
        res.status(200).json({ success: true, message: 'FAQ deleted successfully' });
    } catch (error) {
        console.error('Error deleting FAQ:', error);
        res.status(500).json({ success: false, error: 'Failed to delete FAQ' });
    }
});




module.exports = router;