const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const admin = require('../../firebase');
require('dotenv').config();
const JWT_SECRET = 'adminScrapToken'; 



const multer = require('multer');


const bucket = admin.storage().bucket();
const upload = multer({ storage: multer.memoryStorage() });



const db = admin.firestore();
router.post('/adminLogin', async (req, res) => {
  const { myScrapName, myScrapPass } = req.body;

  console.log("req.body",req.body)

  if (!myScrapName || !myScrapPass) {
    return res.status(400).json({ error: 'All fields are required.' });
  }
  try {
    const snapshot = await db.collection('admin_me').get();
    let admin = null;

    snapshot.forEach(doc => {
      const data = doc.data();
      if (data.myScrapName === myScrapName && data.myScrapPass === myScrapPass) {
        admin = { id: doc.id, ...data };
      }
    });

    if (admin) {
      const token = jwt.sign(
        { id: admin.id, name: admin.myScrapName },
        JWT_SECRET,
        { expiresIn: '1d' }
      );

      return res.status(200).json({
        message: 'Login successful',
        token,
        admin: { id: admin.id, name: admin.myScrapName }
      });
    } else {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
  } catch (error) {
    
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/users', async (req, res) => {
  try {
    const usersRef = db.collection('users');
    const snapshot = await usersRef.get();
    
    if (snapshot.empty) {
      return res.status(404).json({ message: 'No users found' });
    }
    
    const users = [];
    snapshot.forEach(doc => {
      users.push({
        id: doc.id,
        ...doc.data()
      });
    });
    
    res.status(200).json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/delete_account', async (req, res) => {
  const userEmail = req.query.userId;

  if (!userEmail) {
    return res.status(400).json({ error: 'Missing userId (email) in query params' });
  }

  try {
    const db = admin.firestore();
    const userRef = db.collection('users').doc(userEmail);

    const userDoc = await userRef.get();
    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found in Firestore' });
    }

    // 🔥 Delete subcollections (e.g., addresses, notifications)
    const subcollections = ['addresses', 'notifications'];
    for (const sub of subcollections) {
      const subColRef = userRef.collection(sub);
      const subDocs = await subColRef.listDocuments();
      const batch = db.batch();

      subDocs.forEach(doc => batch.delete(doc));
      if (subDocs.length > 0) {
        await batch.commit();
      }
    }

    // 🔥 Delete Firestore user document
    await userRef.delete();

    // 🔥 Delete Firebase Auth user by email
    const userRecord = await admin.auth().getUserByEmail(userEmail);
    await admin.auth().deleteUser(userRecord.uid);

    return res.status(200).json({ message: `User ${userEmail} deleted successfully` });

  } catch (err) {
    console.error('Error deleting account:', err);
    return res.status(500).json({ error: 'Internal server error', details: err.message });
  }
});



// router.delete('/users/:email', async (req, res) => {
//   try {
//     const userEmail = req.params.email;

//     if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail)) {
//       return res.status(400).json({ error: 'Invalid email format' });
//     }

//     // Check if user exists
//     const userRef = db.collection('users').doc(userEmail);
//     const doc = await userRef.get();
    
//     if (!doc.exists) {
//       return res.status(404).json({ error: 'User not found' });
//     }

//     // Check if user has any orders
//     const userData = doc.data();
//     if (userData.orders && userData.orders.length > 0) {
//       return res.status(400).json({ 
//         error: 'Cannot delete user with existing orders',
//         orderCount: userData.orders.length
//       });
//     }

//     // console.log("userref",userData)
//     await userRef.delete();

//     return res.status(200).json({
//       success: true,
//       message: 'User deleted successfully',
//       deletedUserEmail: userEmail
//     });

//   } catch (error) {
//     console.error('Error deleting user:', error);
//     return res.status(500).json({
//       error: 'Failed to delete user',
//       details: error.message
//     });
//   }
// });


router.delete('/delete-user', async (req, res) => {
    const { identifier } = req.body;

    if (!identifier) {
        return res.status(400).json({ error: 'Email or phone is required' });
    }

    console.log("identifier",identifier)

    try {
        let userRecord;
        let userEmail;

        if (identifier.includes('@')) {
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
                return res.status(400).json({ error: 'Invalid email format' });
            }
            userEmail = identifier;
            userRecord = await admin.auth().getUserByEmail(identifier);
        } else {
            let phoneNumber = identifier.startsWith('+') ? identifier : `+91${identifier}`;
            phoneNumber = phoneNumber.replace(/\s+/g, '');
            console.log(phoneNumber);
            // console/localStorage("its there");
            userRecord = await admin.auth().getUserByPhoneNumber(phoneNumber);
            console.log("userRecord",userRecord)
            userEmail = phoneNumber.slice(-10);
            // console.log("i have delete now"); // Use phone number as document ID if email is undefined
        }

        // Make sure we have a valid document path
        if (!userEmail) {
            return res.status(400).json({ error: 'Cannot identify user document - no email or phone number found' });
        }
        
        const userRef = db.collection('users').doc(userEmail);
        const doc = await userRef.get();

        if (!doc.exists) {
            return res.status(404).json({ error: 'User not found in database' });
        }

        const userData = doc.data();
        if (userData.orders && userData.orders.length > 0) {
            return res.status(400).json({
                error: 'Cannot delete user with existing orders',
                orderCount: userData.orders.length
            });
        }

        await userRef.delete();
        await admin.auth().deleteUser(userRecord.uid);

        return res.status(200).json({
            success: true,
            message: 'User deleted successfully',
            deletedUser: {
                uid: userRecord.uid,
                email: userRecord.email,
                phoneNumber: userRecord.phoneNumber
            }
        });

    } catch (error) {
        console.error('Error deleting user:', error);

        if (error.code === 'auth/user-not-found') {
            return res.status(404).json({ error: 'User not found in authentication system' });
        }

        return res.status(500).json({
            error: 'Failed to delete user',
            details: error.message
        });
    }
});






router.get('/partners', async (req, res) => {
  try {
    const snapshot = await db.collection('partners').get();

    
    
    const partners = [];
    snapshot.forEach(doc => {
      // console.log("data",doc.data())
      partners.push({ id: doc.id, ...doc.data() });
    });

    // console.log("partners",partners)
    
    res.status(200).json({
      success: true,
      total: partners.length,
      partners
    });
    
  } catch (error) {
    console.error('Error fetching partners:', error);
    res.status(500).json({ error: 'Failed to fetch partners', details: error.message });
  }
});


router.delete('/delete-partner/:partnerId', async (req, res) => {
  try {
    const { partnerId } = req.params;

    if (!partnerId) {
      return res.status(400).json({
        success: false,
        error: 'Partner ID is required'
      });
    }

    const partnerRef = db.collection('partners').doc(partnerId);
    const partnerDoc = await partnerRef.get();

    if (!partnerDoc.exists) {
      return res.status(404).json({
        success: false,
        error: 'Partner not found'
      });
    }

    const [files] = await bucket.getFiles({ prefix: `partners/${partnerId}/` });

    for (const file of files) {
      try {
        await file.delete();
      } catch (fileError) {
        console.warn(`Failed to delete file ${file.name}:`, fileError);
      }
    }

    await partnerRef.delete();

    try {
      await admin.auth().deleteUser(partnerId);
    } catch (authError) {
      console.warn(`Could not delete auth user (${partnerId}):`, authError.message);
    }

    return res.status(200).json({
      success: true,
      message: 'Partner and associated data deleted successfully',
      partnerId: partnerId
    });

  } catch (error) {
    console.error('Delete partner error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to delete partner',
      details: error.message
    });
  }
});



async function verifyAdmin(adminId) {
  const adminDoc = await db.collection('admin_me').doc(adminId).get();
  return adminDoc.exists;
}


router.post('/approve-partner', async (req, res) => {
  try {
    // console.log("req.body",req.body)
    const { adminId, partnerPhone, action, rejectionReason } = req.body;

    const isAdmin = await verifyAdmin(adminId);
    if (!isAdmin) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const partnerRef = db.collection('partners').doc(partnerPhone);
    const partnerDoc = await partnerRef.get();

    if (!partnerDoc.exists) {
      return res.status(404).json({ error: 'Partner not found' });
    }

    if (action === 'approve') {
      await partnerRef.update({
        status: 'approved',
        approvedBy: adminId,
        approvedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });

      try {
        await admin.auth().updateUser(partnerPhone, { disabled: false });
      } catch (authError) {
        console.warn('Auth account enable failed:', authError);
      }

      return res.json({ success: true, message: 'Partner approved successfully' });

    } else if (action === 'reject') {
      // Update partner status
      await partnerRef.update({
        status: '0',
        rejectedBy: adminId,
        rejectionReason: rejectionReason || 'Not specified',
        rejectedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });

    
      return res.json({ success: true, message: 'Partner rejected' });

    } else {
      return res.status(400).json({ error: 'Invalid action' });
    }

  } catch (error) {
    console.error('Admin approval error:', error);
    res.status(500).json({ error: 'Approval process failed', details: error.message });
  }
});

const updateFields = [
  { name: 'profilePhoto', maxCount: 1 },
  { name: 'aadhaarFront', maxCount: 1 },
  { name: 'aadhaarBack', maxCount: 1 },
  { name: 'panCard', maxCount: 1 },
  { name: 'drivingLicense', maxCount: 1 },
  { name: 'vehicleRC', maxCount: 1 }
];

router.post('/update-partner/:partnerId', upload.fields(updateFields), async (req, res) => {
  try {
    const { partnerId } = req.params;
    const {
      fullName,
      email,
      vehicleType,
      address,
      bankDetails,
      status 
    } = req.body;

    if (!partnerId) {
      return res.status(400).json({ 
        success: false,
        error: 'Partner ID is required' 
      });
    }

    const partnerRef = db.collection('partners').doc(partnerId);
    const partnerDoc = await partnerRef.get();
    
    if (!partnerDoc.exists) {
      return res.status(404).json({ 
        success: false,
        error: 'Partner not found' 
      });
    }

    const currentData = partnerDoc.data();
    const documents = { ...currentData.documents };

    // Handle file uploads if any
    if (req.files) {
      for (const [fieldName, fileArray] of Object.entries(req.files)) {
        const file = fileArray[0];
        const fileName = `partners/${partnerId}/${fieldName}_${Date.now()}`;
        const fileUpload = bucket.file(fileName);

        // Delete old file if exists
        if (documents[fieldName]) {
          try {
            const oldFileName = documents[fieldName].split('/').pop();
            await bucket.file(`partners/${partnerId}/${oldFileName}`).delete();
          } catch (deleteError) {
            console.warn(`Could not delete old ${fieldName}:`, deleteError);
          }
        }

        // Upload new file
        await fileUpload.save(file.buffer, {
          metadata: { contentType: file.mimetype }
        });

        const [url] = await fileUpload.getSignedUrl({
          action: 'read',
          expires: '03-09-2491'
        });

        documents[fieldName] = url;
      }
    }

    // Prepare update data
    const updateData = {
      ...(fullName && { fullName }),
      ...(email && { email }),
      ...(vehicleType && { vehicleType }),
      ...(address && { address }),
      ...(bankDetails && { bankDetails: JSON.parse(bankDetails) }),
      documents,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...(status && ['pending', 'approved', 'rejected', 'suspended'].includes(status) && { status })
    };

    // Update Firestore
    await partnerRef.update(updateData);

    // Update Auth if email/name changed
    if (email || fullName) {
      try {
        await admin.auth().updateUser(partnerId, {
          ...(email && { email }),
          ...(fullName && { displayName: fullName })
        });
      } catch (authError) {
        console.warn('Auth update failed:', authError);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Partner updated successfully',
      partnerId,
      updatedFields: Object.keys(updateData)
    });

  } catch (error) {
    console.error('Partner update error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Update failed', 
      details: error.message 
    });
  }
});




// router.get("/scrap_analytics", async (req, res) => {
//   try {
//     const currentYear = new Date().getFullYear();
    
//     // Get all scrap types first to map IDs to names
//     const scrapTypesSnapshot = await db.collection('scrap_types').get();
//     const scrapTypes = {};
//     scrapTypesSnapshot.forEach(doc => {
//       scrapTypes[doc.data().id] = doc.data();
//     });

//     // Get all orders for the current year
//     const ordersSnapshot = await db.collection('orders')
//       .where('createdAt', '>=', new Date(`${currentYear}-01-01`))
//       .get();

//     // Initialize monthly data structure
//     const monthlyData = {};
//     const months = [
//       'January', 'February', 'March', 'April', 'May', 'June',
//       'July', 'August', 'September', 'October', 'November', 'December'
//     ];

//     months.forEach(month => {
//       monthlyData[month] = {};
//       // Initialize each scrap type for the month
//       Object.keys(scrapTypes).forEach(scrapId => {
//         monthlyData[month][scrapTypes[scrapId].name] = {
//           quantity: 0,
//           totalValue: 0
//         };
//       });
//     });

//     // Process each order
//     ordersSnapshot.forEach(orderDoc => {
//       const order = orderDoc.data();
//       if (!order.createdAt || !order.items) return;

//       const orderDate = order.createdAt.toDate();
//       const monthName = months[orderDate.getMonth()];
//       // console.log("month name  " + monthName);

//       order.items.forEach(item => {
//         if (!item.scrapType || !item.scrapType.id || !item.quantity) return;
        
//         const scrapTypeId = item.scrapType.id;
//         // console.log(scrapTypeId);
//         const scrapType = scrapTypes[scrapTypeId];
//         if (!scrapType){
//           console.log("dont wanna go ahead");
//           return;
//         } 

//         // console.log("There you are go"  + item.quantity);

//         const quantity = Number(item.quantity) || 0;
//         const rate = Number(scrapType.ratePerKg) || 0;
//         const value = quantity * rate;


//         monthlyData[monthName][scrapType.name].quantity += quantity;
//         monthlyData[monthName][scrapType.name].totalValue += value;
        
//         // console.log("this one is the monthly data"  +  monthlyData[monthName][scrapType.name].quantity);
//       });
    
//         });

//     res.status(200).json({
//       success: true,
//       data: monthlyData,
//       year: currentYear
//     });

//   } catch (e) {
//     res.status(500).json({
//       success: false,
//       error: "Failed to fetch scrap analytics",
//       message: e.message
//     });
//   }
// });


router.get("/scrap_analytics_range", async (req, res) => {
  try {
    console.log(req.query)
    const { fromDate, toDate } = req.query;

    // Validate date inputs
    if (!fromDate || !toDate) {
      return res.status(400).json({
        success: false,
        error: "Missing fromDate or toDate parameters"
      });
    }

    // Convert to Date objects
    const startDate = new Date(fromDate);
    const endDate = new Date(toDate);

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      return res.status(400).json({
        success: false,
        error: "Invalid date format. Use YYYY-MM-DD"
      });
    }

    const scrapTypesSnapshot = await db.collection('scrap_types').get();
    const scrapTypes = {};
    scrapTypesSnapshot.forEach(doc => {
      const data = doc.data();
      scrapTypes[data.id] = data;
    });


    // CReated at (to fnd all the between the given date span)
    const ordersSnapshot = await db.collection('orders')
      .where('createdAt', '>=', startDate)
      .where('createdAt', '<=', endDate)
      .get();

    const totals = {};
    Object.keys(scrapTypes).forEach(scrapId => {
      totals[scrapTypes[scrapId].name] = {
        quantity: 0,
        totalValue: 0
      };
    });

    ordersSnapshot.forEach(orderDoc => {
      const order = orderDoc.data();
      if (!order.items) return;

      order.items.forEach(item => {
        if (!item.scrapType?.id || !item.quantity) return;
        
        const scrapType = scrapTypes[item.scrapType.id];
        if (!scrapType) return;

        const quantity = Number(item.quantity) || 0;
        const rate = Number(scrapType.ratePerKg) || 0;
        const value = quantity * rate;

        totals[scrapType.name].quantity += quantity;
        totals[scrapType.name].totalValue += value;
      });
    });

    // reduce krenge to get all the totals
    const grandTotals = {
      totalQuantity: Object.values(totals).reduce((sum, item) => sum + item.quantity, 0),
      totalValue: Object.values(totals).reduce((sum, item) => sum + item.totalValue, 0)
    };


    res.status(200).json({
      success: true,
      data: {
        scrapTypeTotals: totals,
        grandTotals,
        dateRange: {
          from: fromDate,
          to: toDate
        }
      }
    });

  } catch (e) {
    res.status(500).json({
      success: false,
      error: "Failed to fetch scrap totals",
      message: e.message
    });
  }
});


// router.get("/user_scrap_totals", async (req, res) => {
//   try {
//     console.log(req.query)
//     const { fromDate, toDate } = req.query;

//     // Validate inputs
//     if (!fromDate || !toDate) {
//       return res.status(400).json({
//         success: false,
//         error: "Missing fromDate or toDate parameters"
//       });
//     }

//     // Convert to Date objects
//     const startDate = new Date(fromDate);
//     const endDate = new Date(toDate);

//     if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
//       return res.status(400).json({
//         success: false,
//         error: "Invalid date format. Use YYYY-MM-DD"
//       });
//     }

//     // Get all orders within date range
//     const ordersSnapshot = await db.collection('orders')
//       .where('createdAt', '>=', startDate)
//       .where('createdAt', '<=', endDate)
//       .get();

//     // Initialize data structure to track user totals
//     const userTotals = {};

//     // Process each order
//     ordersSnapshot.forEach(orderDoc => {
//       const order = orderDoc.data();
//       if (!order.items || !order.userId) return;

//       const userId = order.userId;
      
//       // Initialize user entry if not exists
//       if (!userTotals[userId]) {
//         userTotals[userId] = {
//           totalQuantity: 0,
//           totalValue: 0,
//           orderCount: 0
//         };
//       }

//       // Count this order
//       userTotals[userId].orderCount++;

//       // Process each item in order
//       order.items.forEach(item => {
//         if (!item.quantity) return;

//         const quantity = Number(item.quantity) || 0;
//         const rate = item.scrapType?.ratePerKg ? Number(item.scrapType.ratePerKg) : 0;
//         const value = quantity * rate;

//         // Update user totals
//         userTotals[userId].totalQuantity += quantity;
//         userTotals[userId].totalValue += value;
//       });
//     });

//     // Get user details for the response
//     const usersSnapshot = await db.collection('users')
//       .where('email', 'in', Object.keys(userTotals))
//       .get();

//     const usersData = [];
//     usersSnapshot.forEach(userDoc => {
//       const userData = userDoc.data();
//       const totals = userTotals[userData.email] || {};
      
//       usersData.push({
//         userId: userData.email,
//         name: userData.name || 'Unknown',
//         phone: userData.phone || '',
//         totalQuantity: totals.totalQuantity || 0,
//         totalValue: totals.totalValue || 0,
//         orderCount: totals.orderCount || 0
//       });
//     });

//     // Calculate overall totals
//     const grandTotals = {
//       totalQuantity: usersData.reduce((sum, user) => sum + user.totalQuantity, 0),
//       totalValue: usersData.reduce((sum, user) => sum + user.totalValue, 0),
//       totalUsers: usersData.length,
//       totalOrders: usersData.reduce((sum, user) => sum + user.orderCount, 0)
//     };

//     res.status(200).json({
//       success: true,
//       data: {
//         users: usersData,
//         grandTotals,
//         dateRange: {
//           from: fromDate,
//           to: toDate
//         }
//       }
//     });

//   } catch (e) {
//     console.error("Error in user_scrap_totals:", e);
//     res.status(500).json({
//       success: false,
//       error: "Failed to fetch user scrap totals",
//       message: e.message
//     });
//   }
// });



router.get("/user_scrap_totals", async (req, res) => {
  try {
    const { fromDate, toDate } = req.query;

    if (!fromDate || !toDate) {
      return res.status(400).json({
        success: false,
        error: "Missing fromDate or toDate parameters"
      });
    }

    const startDate = new Date(fromDate);
    const endDate = new Date(toDate);

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      return res.status(400).json({
        success: false,
        error: "Invalid date format. Use YYYY-MM-DD"
      });
    }

    const ordersSnapshot = await db.collection('orders')
      .where('createdAt', '>=', startDate)
      .where('createdAt', '<=', endDate)
      .get();

    const userTotals = {};

    ordersSnapshot.forEach(orderDoc => {
      const order = orderDoc.data();
      if (!order.items || !order.userId) return;

      const userId = order.userId;
      
      if (!userTotals[userId]) {
        userTotals[userId] = {
          totalQuantity: 0,
          totalValue: 0,
          orderCount: 0
        };
      }

      userTotals[userId].orderCount++;

      order.items.forEach(item => {
        if (!item.quantity) return;

        const quantity = Number(item.quantity) || 0;
        const rate = item.scrapType?.ratePerKg ? Number(item.scrapType.ratePerKg) : 0;
        const value = quantity * rate;

        userTotals[userId].totalQuantity += quantity;
        userTotals[userId].totalValue += value;
      });
    });

    const userIds = Object.keys(userTotals);
    if (userIds.length === 0) {
      return res.status(200).json({
        success: true,
        data: {
          users: [],
          grandTotals: {
            totalQuantity: 0,
            totalValue: 0,
            totalUsers: 0,
            totalOrders: 0
          },
          dateRange: {
            from: fromDate,
            to: toDate
          }
        }
      });
    }


    const usersSnapshot = await db.collection('users')
      .where('email', 'in', userIds)
      .get();

    const usersData = [];
    usersSnapshot.forEach(userDoc => {
      const userData = userDoc.data();
      const totals = userTotals[userData.email] || {};
      
      usersData.push({
        userId: userData.email,
        name: userData.name || 'Unknown',
        phone: userData.phone || '',
        totalQuantity: totals.totalQuantity || 0,
        totalValue: totals.totalValue || 0,
        orderCount: totals.orderCount || 0
      });
    });

  
    const grandTotals = {
      totalQuantity: usersData.reduce((sum, user) => sum + user.totalQuantity, 0),
      totalValue: usersData.reduce((sum, user) => sum + user.totalValue, 0),
      totalUsers: usersData.length,
      totalOrders: usersData.reduce((sum, user) => sum + user.orderCount, 0)
    };

    res.status(200).json({
      success: true,
      data: {
        users: usersData,
        grandTotals,
        dateRange: {
          from: fromDate,
          to: toDate
        }
      }
    });

  } catch (e) {
    console.error("Error in user_scrap_totals:", e);
    res.status(500).json({
      success: false,
      error: "Failed to fetch user scrap totals",
      message: e.message
    });
  }
});


router.get('/get-buyers', async (req, res) => {
  try {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET');
    res.set('Access-Control-Allow-Headers', 'Content-Type');

    const { status } = req.query;

    let buyersQuery = db.collection('approvedBuyers');

    // Add status filter if provided
    if (status && ['approved', 'pending', 'rejected'].includes(status)) {
      buyersQuery = buyersQuery.where('status', '==', status);
    }

    // Get all buyers
    const buyersSnapshot = await buyersQuery
      .orderBy('createdAt', 'desc')
      .get();

    const buyers = [];
    buyersSnapshot.forEach(doc => {
      buyers.push({
        id: doc.id,
        ...doc.data(),
        createdAt: doc.data().createdAt?.toDate()?.toISOString(),
        updatedAt: doc.data().updatedAt?.toDate()?.toISOString(),
        approvedAt: doc.data().approvedAt?.toDate()?.toISOString()
      });
    });

    return res.status(200).json({
      success: true,
      data: buyers,
      count: buyers.length
    });

  } catch (error) {
    console.error('Error fetching buyers:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch buyers',
      details: error.message
    });
  }
});



router.post('/add-buyer', upload.single('file'), async (req, res) => {
  try {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type');

    const {
      name,
      company,
      contact,
      designation,
      scrapTypes,
      approvedBy,
      description,
      quantity,
      rate
    } = req.body;
  
    // Validate required fields
    if (!name || !contact || !scrapTypes || !approvedBy  || !description || !quantity || !rate) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields',
        required: ['name', 'contact', 'scrapTypes', 'approvedBy']
      });
    }

    if (!/^\d{10}$/.test(contact)) {
      return res.status(400).json({ 
        success: false,
        error: 'Contact number must be 10 digits' 
      });
    }

    let fileUrl = null;
    let filePath = null;
    if (req.file) {
      try {
        const file = req.file;
        const fileName = `buyer-docs/${Date.now()}_${file.originalname}`;
        filePath = fileName;
        const fileUpload = bucket.file(fileName);
        const blobStream = fileUpload.createWriteStream({
          metadata: {
            contentType: file.mimetype
          },
          resumable: false
        });

        blobStream.on('error', (err) => {
          throw new Error('File upload failed');
        });

        blobStream.on('finish', async () => {
          await fileUpload.makePublic();
        });

        blobStream.end(file.buffer);

        await new Promise((resolve, reject) => {
          blobStream.on('finish', resolve);
          blobStream.on('error', reject);
        });

        fileUrl = `https://storage.googleapis.com/${bucket.name}/${fileName}`;
      } catch (uploadErr) {
        console.error('File upload error:', uploadErr);
        return res.status(500).json({ 
          success: false,
          error: 'File upload failed' 
        });
      }
    }


    const normalizedScrapTypes = Array.isArray(scrapTypes) 
      ? scrapTypes 
      : [scrapTypes];

    const buyerData = {
      name,
      company: company || null,
      contact,
      designation: designation || null,
      scrapTypes: normalizedScrapTypes,
      documents: fileUrl ? {
        url: fileUrl,
        path: filePath
      } : null,
      status: 'approved',
      approvedBy,
      description,
      quantity,
      rate,
      approvedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    const buyerRef = await db.collection('approvedBuyers').add(buyerData);



    return res.status(200).json({
      success: true,
      message: 'Buyer added successfully',
      buyerId: buyerRef.id,
      fileUrl: fileUrl,
      buyerData: {
        ...buyerData,
        id: buyerRef.id
      }
    });

  } catch (error) {
    console.error('Error adding buyer:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to add buyer',
      details: error.message
    });
  }
});



router.delete('/delete-buyer/:buyerId', async (req, res) => {
  try {
    const { buyerId } = req.params;

    console.log("buyerId",buyerId)

    if (!buyerId) {
      return res.status(400).json({
        success: false,
        error: 'Missing buyerId parameter'
      });
    }

    const buyerRef = db.collection('approvedBuyers').doc(buyerId);
    const buyerDoc = await buyerRef.get();

    console.log("buyerDoc",buyerDoc)

    if (!buyerDoc.exists) {
      return res.status(404).json({
        success: false,
        error: 'Buyer not found'
      });
    }

    

    const buyerData = buyerDoc.data();

    if (buyerData.documents && buyerData.documents.path) {
      try {
        const file = bucket.file(buyerData.documents.path);
        await file.delete();
      } catch (fileErr) {
        console.error('File deletion error:', fileErr);
      }
    }

    await buyerRef.delete();

    return res.status(200).json({
      success: true,
      message: 'Buyer deleted successfully',
      buyerId: buyerId
    });

  } catch (error) {
    console.error('Error deleting buyer:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to delete buyer',
      details: error.message
    });
  }
});



router.put('/update-buyer/:buyerId', upload.single('file'), async (req, res) => {
  try {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, PUT');
    res.set('Access-Control-Allow-Headers', 'Content-Type');

    const { buyerId } = req.params;
    const {
      name,
      company,
      contact,
      designation,
      scrapTypes,
      approvedBy,
      description,
      quantity,
      rate,
      status
    } = req.body;

    if (!buyerId) {
      return res.status(400).json({
        success: false,
        error: 'Missing buyerId parameter'
      });
    }

    const buyerRef = db.collection('approvedBuyers').doc(buyerId);
    const buyerDoc = await buyerRef.get();

    if (!buyerDoc.exists) {
      return res.status(404).json({
        success: false,
        error: 'Buyer not found'
      });
    }

    const existingData = buyerDoc.data();

    let fileUrl = existingData.documents?.url || null;
    let filePath = existingData.documents?.path || null;
    
    if (req.file) {
      try {
        if (filePath) {
          try {
            await bucket.file(filePath).delete();
          } catch (deleteErr) {
            console.error('Old file deletion error:', deleteErr);
          }
        }

        const file = req.file;
        const fileName = `buyer-docs/${Date.now()}_${file.originalname}`;
        filePath = fileName;
        const fileUpload = bucket.file(fileName);
        const blobStream = fileUpload.createWriteStream({
          metadata: {
            contentType: file.mimetype
          },
          resumable: false
        });

        blobStream.on('error', (err) => {
          throw new Error('File upload failed');
        });

        blobStream.on('finish', async () => {
          await fileUpload.makePublic();
        });

        blobStream.end(file.buffer);

        await new Promise((resolve, reject) => {
          blobStream.on('finish', resolve);
          blobStream.on('error', reject);
        });

        fileUrl = `https://storage.googleapis.com/${bucket.name}/${fileName}`;
      } catch (uploadErr) {
        console.error('File upload error:', uploadErr);
        return res.status(500).json({ 
          success: false,
          error: 'File upload failed' 
        });
      }
    }

    const updateData = {
      ...(name && { name }),
      ...(company !== undefined && { company: company || null }),
      ...(contact && { contact }),
      ...(designation !== undefined && { designation: designation || null }),
      ...(scrapTypes && { 
        scrapTypes: Array.isArray(scrapTypes) ? scrapTypes : [scrapTypes] 
      }),
      ...(approvedBy && { approvedBy }),
      ...(description && { description }),
      ...(quantity && { quantity: Number(quantity) }),
      ...(rate && { rate: Number(rate) }),
      ...(status && ['approved', 'pending', 'rejected'].includes(status) && { status }),
      documents: fileUrl ? { url: fileUrl, path: filePath } : null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      lastUpdatedBy: approvedBy || existingData.approvedBy
    };

    Object.keys(updateData).forEach(key => updateData[key] === undefined && delete updateData[key]);

    await buyerRef.update(updateData);

    const updatedDoc = await buyerRef.get();
    const updatedData = updatedDoc.data();

    return res.status(200).json({
      success: true,
      message: 'Buyer updated successfully',
      buyerId: buyerId,
      fileUrl: fileUrl,
      buyerData: {
        ...updatedData,
        id: buyerId
      }
    });

  } catch (error) {
    console.error('Error updating buyer:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update buyer',
      details: error.message
    });
  }
});


router.get('/dashCounts', async (req, res) => {
  try {
    const db = admin.firestore();
    const collections = [
      'zones',
      'orders',
      'partners',
      'scrap_types',
      'users',
      'blogs',
      'bulkEnquiries',
      'buyerEnquiry',
      'campaignEnquiry'
    ];

    const counts = {};
    for (const collection of collections) {
      try {
        const snapshot = await db.collection(collection).get();
        counts[collection] = snapshot.size;
      } catch (error) {
        console.error(`Error counting ${collection}:`, error);
        counts[collection] = null;
      }
    }
    
    // Count approvedBuyers separately
    try {
      const buyersSnapshot = await db.collection('approvedBuyers').get();
      counts['buyers'] = buyersSnapshot.size;
    } catch (error) {
      console.error(`Error counting approvedBuyers:`, error);
      counts['buyers'] = null;
    }

    res.json({
      success: true,
      counts,
      timestamp: admin.firestore.FieldValue.serverTimestamp()
    });

  } catch (error) {
    console.error('Error getting collection counts:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to get collection counts'
    });
  }
});





// const storesRef = db.collection('stores');

// router.post('/store/add', async (req, res) => {
//   try {
//     const { store_name, store_address, latitude, longitude } = req.body;

//     const newDoc = storesRef.doc();
//     await newDoc.set({
//       store_name,
//       store_address,
//       location: [latitude, longitude],
//       isActive: true,
//       createdAt: new Date(),
//       updatedAt: new Date()
//     });

//     res.json({ success: true, id: newDoc.id });
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

// router.put('/store/edit/:id', async (req, res) => {
//   try {
//     const { id } = req.params;
//     const { store_name, store_address, latitude, longitude } = req.body;

//     await storesRef.doc(id).update({
//       store_name,
//       store_address,
//       location: [latitude, longitude],
//       updatedAt: new Date()
//     });

//     res.json({ success: true });
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

// router.delete('/store/delete/:id', async (req, res) => {
//   try {
//     const { id } = req.params;
//     await storesRef.doc(id).delete();
//     res.json({ success: true });
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

// router.patch('/store/toggle/:id', async (req, res) => {
//   try {
//     const { id } = req.params;
//     const storeDoc = await storesRef.doc(id).get();
//     if (!storeDoc.exists) return res.status(404).json({ error: 'Store not found' });

//     const currentStatus = storeDoc.data().isActive;
//     await storesRef.doc(id).update({
//       isActive: !currentStatus,
//       updatedAt: new Date()
//     });

//     res.json({ success: true, isActive: !currentStatus });
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

// router.get('/store/all', async (req, res) => {
//   try {
//     const snapshot = await storesRef.get();
    
//     const stores = snapshot.docs.map(doc => ({
//       id: doc.id,
//       ...doc.data()
//     }));

//     res.json({ success: true, stores });
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });



const storesRef = db.collection('stores');

// ADD STORE
router.post('/store/add', async (req, res) => {
  try {
    const { store_name, store_address, latitude, longitude } = req.body;

    const geoPoint = new admin.firestore.GeoPoint(latitude, longitude);

    const newDoc = storesRef.doc();
    await newDoc.set({
      store_name,
      store_address,
      location: geoPoint,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date()
    });

    res.json({ success: true, id: newDoc.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// EDIT STORE
router.put('/store/edit/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { store_name, store_address, latitude, longitude } = req.body;

    const geoPoint = new admin.firestore.GeoPoint(latitude, longitude);

    await storesRef.doc(id).update({
      store_name,
      store_address,
      location: geoPoint,
      updatedAt: new Date()
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE STORE
router.delete('/store/delete/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await storesRef.doc(id).delete();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// TOGGLE ACTIVE/INACTIVE
router.patch('/store/toggle/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const storeDoc = await storesRef.doc(id).get();
    if (!storeDoc.exists) return res.status(404).json({ error: 'Store not found' });

    const currentStatus = storeDoc.data().isActive;
    await storesRef.doc(id).update({
      isActive: !currentStatus,
      updatedAt: new Date()
    });

    res.json({ success: true, isActive: !currentStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


router.get('/store/all', async (req, res) => {
  try {
    const snapshot = await storesRef.get();
    
    const stores = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));

    res.json({ success: true, stores });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});



// router.get('/partners/ratings/all', async (req, res) => {
//   try {
//     const db = admin.firestore();
//     const ratingsSnapshot = await db.collection('partners_rating').get();

//     if (ratingsSnapshot.empty) {
//       return res.status(200).json({ ratings: [] });
//     }

//     const ratingsData = [];

//     for (const doc of ratingsSnapshot.docs) {
//       const data = doc.data();
//       const collectorId = data.collectorId;
//       let collectorName = "Unknown";

//       // Get collector info
//       try {
//         const collectorDoc = await db.collection('partners').doc(String(collectorId)).get();
//         if (collectorDoc.exists) {
//           collectorName = collectorDoc.data().fullName || "Unnamed";
//         }
//       } catch (e) {
//         console.warn(`Failed to fetch collector: ${collectorId}, ${e.message}`);
//       }

//       // Format created date from Firestore document metadata
//       const createTime = doc.createTime.toDate();
//       const formattedDate = `${String(createTime.getDate()).padStart(2, '0')}${String(createTime.getMonth() + 1).padStart(2, '0')}${createTime.getFullYear()}`;

//       ratingsData.push({
//         rating: data.rating || 0,
//         review: data.review || "",
//         collectorName,
//         collectorId,
//         createdAt: formattedDate
//       });
//     }

//     return res.status(200).json({ ratings: ratingsData });
//   } catch (error) {
//     console.error('Error fetching ratings:', error);
//     return res.status(500).json({ error: 'Internal server error' });
//   }
// });



router.get('/partners/ratings/all', async (req, res) => {
  try {
    const db = admin.firestore();
    const ratingsSnapshot = await db.collection('partners_rating').get();

    if (ratingsSnapshot.empty) {
      return res.status(200).json({ ratings: [] });
    }

    const ratingsData = [];

    for (const doc of ratingsSnapshot.docs) {
      const data = doc.data();
      const collectorId = data.collectorId;
      const orderId = data.orderId;
      const userId = data.userId;
      const userName = data.userName;
      let collectorName = "Unknown";

      // Get collector info
      try {
        const collectorDoc = await db.collection('partners').doc(String(collectorId)).get();
        if (collectorDoc.exists) {
          collectorName = collectorDoc.data().fullName || "Unnamed";
        }
      } catch (e) {
        console.warn(`Failed to fetch collector: ${collectorId}, ${e.message}`);
      }

      // Format created date
      const createTime = doc.createTime.toDate();
      const formattedDate = `${String(createTime.getDate()).padStart(2, '0')}${String(createTime.getMonth() + 1).padStart(2, '0')}${createTime.getFullYear()}`;

      ratingsData.push({
        rating: data.rating || 0,
        review: data.review || "",
        collectorName,
        collectorId,
        userId,
        userName,
        orderId,
        createdAt: formattedDate
      });
    }

    return res.status(200).json({ ratings: ratingsData });
  } catch (error) {
    console.error('Error fetching ratings:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});



router.post('/admin/create', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const db = admin.firestore();
    const adminRef = db.collection('admin_me').doc(email);

    const existingDoc = await adminRef.get();
    if (existingDoc.exists) {
      return res.status(400).json({ error: 'Admin with this email already exists.' });
    }

    await adminRef.set({
      myScrapName: email,
      myScrapPass: password
    });

    return res.status(201).json({ message: 'Admin created successfully.' });
  } catch (error) {
    console.error('Error creating admin:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/admin/list', async (req, res) => {
  try {
    const snapshot = await db.collection('admin_me').get();

    const admins = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));

    res.status(200).json({ admins });
  } catch (error) {
    console.error('Error fetching admins:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/admin/update', async (req, res) => {
  try {
    const { email, newPassword } = req.body;

    if (!email || !newPassword) {
      return res.status(400).json({ error: 'Email and new password are required.' });
    }

    const adminRef = db.collection('admin_me').doc(email);
    const doc = await adminRef.get();

    if (!doc.exists) {
      return res.status(404).json({ error: 'Admin not found.' });
    }

    await adminRef.update({ myScrapPass: newPassword });

    res.status(200).json({ message: 'Password updated successfully.' });
  } catch (error) {
    console.error('Error updating password:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/admin/delete/:email', async (req, res) => {
  try {
    const { email } = req.params;

    const adminRef = db.collection('admin_me').doc(email);
    const doc = await adminRef.get();

    if (!doc.exists) {
      return res.status(404).json({ error: 'Admin not found.' });
    }

    await adminRef.delete();

    res.status(200).json({ message: 'Admin deleted successfully.' });
  } catch (error) {
    console.error('Error deleting admin:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});


router.get('/get-completed-orders-weight', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    if (!startDate) {
      return res.status(400).json({ error: 'startDate is required in format YYYY-MM-DD' });
    }
    const start = new Date(startDate);
    const end = endDate ? new Date(endDate) : new Date(startDate);
    end.setHours(23, 59, 59, 999);

    const snapshot = await admin.firestore()
      .collection('partners_orders')
      .where('status', 'in', ['completed', 'paymentProcessed'])
      .get();
    const orders = [];
    let totalWeight = 0;

    snapshot.forEach(doc => {
      const data = doc.data();

      if (
        data.statusTimeline &&
        data.statusTimeline.completed &&
        data.statusTimeline.completed.toDate() >= start &&
        data.statusTimeline.completed.toDate() <= end
      ) {
        const weightValue = parseFloat(data.weight || 0);
        totalWeight += isNaN(weightValue) ? 0 : weightValue;

        orders.push({
          id: doc.id,
          orderId: data.orderId,
          weight: weightValue,
          completedAt: data.statusTimeline.completed.toDate(),
        });
      }
    });

    return res.json({
      count: orders.length,
      totalWeight,
      orders,
    });

  } catch (error) {
    console.error('Error fetching completed orders:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});



module.exports = router;