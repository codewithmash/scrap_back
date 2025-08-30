const admin = require("../../firebase");
const express = require('express');
const router = express.Router();
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });

const bucket = admin.storage().bucket();

const db = admin.firestore()
const { v4: uuidv4 } = require('uuid');

router.post('/send-otp', async (req, res) => {
  try {
    const { phoneNumber } = req.body;


    console.log("req.body",req.body)

    if (!phoneNumber) {
      return res.status(400).json({ error: 'Phone number is required' });
    }

    // Format phone number
    const formattedPhone = phoneNumber.startsWith('+') ? phoneNumber : `+91${phoneNumber}`;

    // Check if user exists and their status
   

    // Send OTP via Firebase
    const verificationId = await admin.auth().PhoneAuthProvider.verifyPhoneNumber(
      formattedPhone,
      new admin.auth.RecaptchaVerifier('recaptcha-container', {
        size: 'invisible',
        callback: () => {} // Required but unused
      })
    );

    // Store verification ID in session
    req.session.verificationId = verificationId;
    req.session.otpPhoneNumber = formattedPhone;

    res.status(200).json({
      success: true,
      message: 'OTP sent successfully',
      verificationId,
      userExists: false
    });
    
  } catch (error) {
    console.error('Error sending OTP:', error);
    
    // Handle specific Firebase errors
    if (error.code === 'auth/too-many-requests') {
      return res.status(429).json({ 
        error: 'Too many attempts',
        details: 'Please try again later'
      });
    }
    
    res.status(500).json({ 
      error: 'Failed to send OTP',
      details: error.message,
      code: error.code 
    });
  }
});

router.post('/verify-otp', async (req, res) => {
  try {
    const { phoneNumber, otp } = req.body;

    if (!phoneNumber || !otp) {
      return res.status(400).json({ error: 'Phone number and OTP are required' });
    }

    // Format phone number
    const formattedPhone = phoneNumber.startsWith('+') ? phoneNumber : `+91${phoneNumber}`;

    const auth = admin.auth();
    const verificationId = req.session.verificationId; // From send-otp
    
    const credential = await auth.PhoneAuthProvider.credential(verificationId, otp);
    const userCredential = await auth.signInWithCredential(credential);
    const authToken = await userCredential.user.getIdToken();

    const partnerDoc = await db.collection('partners').doc(formattedPhone).get();

    if (!partnerDoc.exists) {
      return res.status(200).json({
        success: true,
        message: 'OTP verified successfully',
        userExists: false,
        phoneNumber: formattedPhone,
        authToken
      });
    }

    const partnerData = partnerDoc.data();

    const response = {
      success: true,
      userExists: true,
      phoneNumber: formattedPhone,
      authToken,
      approvalStatus: partnerData.status || 'unknown',
      fullName: partnerData.fullName,
      email: partnerData.email
    };

    switch (partnerData.status) {
      case 'approved':
        response.message = 'Your account is approved and active';
        response.userDetails = {
          ...partnerData,
          documents: partnerData.documents || null
        };
        break;

      case 'pending':
        response.message = 'Your application is under review';
        response.details = 'Please wait for admin approval';
        if (partnerData.submittedAt) {
          response.pendingSince = partnerData.submittedAt.toDate().toISOString();
        }
        break;

      case 'rejected':
        response.message = 'Your application was rejected';
        response.details = partnerData.rejectionReason || 'No reason provided';
        if (partnerData.rejectedAt) {
          response.rejectedOn = partnerData.rejectedAt.toDate().toISOString();
        }
        if (partnerData.rejectedBy) {
          response.rejectedBy = partnerData.rejectedBy;
        }
        break;

      default:
        response.message = 'Your application status is unknown';
        response.details = 'Please contact support';
    }

    res.status(200).json(response);

  } catch (error) {
    console.error('OTP verification error:', error);
    
    if (error.code === 'auth/invalid-verification-code') {
      return res.status(400).json({ 
        error: 'Invalid OTP code',
        details: 'The provided OTP is incorrect or expired' 
      });
    }
    
    res.status(400).json({ 
      error: 'OTP verification failed',
      details: error.message,
      code: error.code 
    });
  }
});

const uploadFields = [
  { name: 'profilePhoto', maxCount: 1 },
  { name: 'aadhaarFront', maxCount: 1 },
  { name: 'aadhaarBack', maxCount: 1 },
  { name: 'panCard', maxCount: 1 },
  { name: 'drivingLicense', maxCount: 1 },
  { name: 'vehicleRC', maxCount: 1 }
];

router.post('/signup', upload.fields(uploadFields), async (req, res) => {
  try {

   

   var  { 
      phoneNumber, 
      fullName, 
      email,
      vehicleType,
      address,
      bankDetails 
    } = req.body;

     
    phoneNumber = phoneNumber.startsWith('+') ? phoneNumber : `+91${phoneNumber}`;

    // Basic validation
    if (!phoneNumber || !fullName) {
      return res.status(400).json({ error: 'Phone number and full name are required' });
    }

    const partnerRef = db.collection('partners').doc(phoneNumber);
    const partnerDoc = await partnerRef.get();
    
    if (partnerDoc.exists) {
      return res.status(400).json({ error: 'Partner already registered' });
    }

    const documents = {};
    for (const [fieldName, fileArray] of Object.entries(req.files)) {
      const file = fileArray[0];
      const fileName = `partners/${phoneNumber}/${fieldName}_${Date.now()}`;
      const fileUpload = bucket.file(fileName);

      await fileUpload.save(file.buffer, {
        metadata: { contentType: file.mimetype }
      });

      const [url] = await fileUpload.getSignedUrl({
        action: 'read',
        expires: '03-09-2491' 
      });

      documents[fieldName] = url;
    }

    const partnerData = {
      phoneNumber,
      fullName,
      email: email || null,
      vehicleType: vehicleType || 'Not specified',
      address: address || null,
      bankDetails: bankDetails ? JSON.parse(bankDetails) : null,
      documents,
      status: 'pending', 
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };



    await partnerRef.set(partnerData);

    try {
      await admin.auth().createUser({
        uid: phoneNumber,
        phoneNumber,
        email: email || undefined,
        displayName: fullName,
        disabled: true 
      });
    } catch (authError) {
      console.warn('Auth account creation failed:', authError);
    }

    res.status(201).json({
      success: true,
      message: 'Registration submitted for admin approval',
      partnerId: phoneNumber
    });

  } catch (error) {
    console.error('Partner signup error:', error);
    res.status(500).json({ error: 'Registration failed', details: error.message });
  }
});

router.post('/approve-partner', async (req, res) => {
  try {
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
        status: 'rejected',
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


router.get('/partner/:partnerId', async (req, res) => {
  const { partnerId } = req.params;

  if (!partnerId) {
    return res.status(400).json({ error: 'Partner ID is required.' });
  }

  try {
    const partnerRef = db.collection('partners').doc(partnerId);
    const partnerDoc = await partnerRef.get();

    if (!partnerDoc.exists) {
      return res.status(404).json({ error: 'Partner not found.' });
    }

    const partnerData = partnerDoc.data();

    return res.status(200).json({
      success: true,
      partner: partnerData
    });
  } catch (error) {
    console.error('Error fetching partner details:', error);
    return res.status(500).json({
      error: 'Failed to fetch partner details.',
      details: error.message
    });
  }
});


async function verifyAdmin(adminId) {
  const adminDoc = await db.collection('admin_me').doc(adminId).get();
  return adminDoc.exists;
}



router.get('/today/:collectorId', async (req, res) => {
  try {
    const { collectorId } = req.params;
    console.log("collectorId",collectorId)
    const db = admin.firestore();
    const now = new Date();
    const startOfToday = new Date(now.setHours(0, 0, 0, 0));
    const endOfToday = new Date(now.setHours(23, 59, 59, 999));

    const snapshot = await db.collection('partners_orders')
      .where('collectorId', '==', collectorId)
      .where('originalOrderData.pickupDate', '>=', startOfToday)
      .where('originalOrderData.pickupDate', '<=', endOfToday)
      .orderBy('originalOrderData.pickupDate')
      .get();

    const pickups = [];
    snapshot.forEach(doc => {
      const order = doc.data();
      pickups.push({
        id: doc.id,
        orderId: order.orderId,
        pickupId: order.originalOrderData?.pickupId || '',
        pickupAddress: order.originalOrderData?.pickupAddress || '',
        pickupDate: order.originalOrderData?.pickupDate?.toDate()?.toISOString(),
        preparationInstructions: order.originalOrderData?.preparationInstructions || '',
        items: order.originalOrderData?.items || [],
        status: order.status
      });
    });

    res.status(200).json({
      success: true,
      collectorId,
      data: pickups,
      count: pickups.length
    });

  } catch (error) {
    console.error('Error fetching today\'s pickups:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch today\'s pickups',
      details: error.message
    });
  }
});

router.get('/count/:collectorId', async (req, res) => {
  try {
    const { collectorId } = req.params;
    const db = admin.firestore();
    const now = new Date();
    const startOfToday = new Date(now.setHours(0, 0, 0, 0));
    const endOfToday = new Date(now.setHours(23, 59, 59, 999));

    const todaySnapshot = await db.collection('partners_orders')
      .where('collectorId', '==', collectorId)
      .where('originalOrderData.pickupDate', '>=', startOfToday)
      .where('originalOrderData.pickupDate', '<=', endOfToday)
      .count()
      .get();

    // Count upcoming pickups (after today)
    const upcomingSnapshot = await db.collection('partners_orders')
      .where('collectorId', '==', collectorId)
      .where('originalOrderData.pickupDate', '>', endOfToday)
      .where('status', '==', 'scheduled')
      .count()
      .get();

    const completedSnapshot = await db.collection('partners_orders')
      .where('collectorId', '==', collectorId)
      // .where('originalOrderData.pickupDate', '>', endOfToday)
      .where('status', '==', 'completed')
      .count()
      .get();

    res.status(200).json({
      success: true,
      collectorId,
      data: {
        todayPickupsCount: todaySnapshot.data().count,
        upcomingPickupsCount: upcomingSnapshot.data().count,
        completedPickupsCount:completedSnapshot.data().count
      }
    });

  } catch (error) {
    console.error('Error counting orders:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to count orders',
      details: error.message
    });
  }
});


router.get('/partner-status', async (req, res) => {
  try {
    const { partnerPhone } = req.query;

    if (!partnerPhone) {
      return res.status(400).json({ error: 'Missing partnerPhone parameter' });
    }

    const partnerRef = db.collection('partners').doc(partnerPhone);
    const partnerDoc = await partnerRef.get();

    if (!partnerDoc.exists) {
      return res.status(404).json({ error: 'Partner not found' });
    }

    const data = partnerDoc.data();

    return res.json({
      success: true,
      partnerPhone,
      status: data.status || 'unknown',
      updatedAt: data.updatedAt || null,
      approvedBy: data.approvedBy || null,
      rejectedBy: data.rejectedBy || null,
      rejectionReason: data.rejectionReason || null,
    });

  } catch (error) {
    console.error('Error fetching partner status:', error);
    res.status(500).json({ error: 'Failed to fetch partner status', details: error.message });
  }
});


router.get('/orders', async (req, res) => {
    try {
        const db = admin.firestore();
        let ordersRef = db.collection('partners_orders');
        
        // Add status filter if provided
        if (req.query.status) {
            ordersRef = ordersRef.where('status', '==', req.query.status);
        }
        
        const snapshot = await ordersRef.get();
        
        if (snapshot.empty) {
            return res.status(404).json({ 
                message: req.query.status 
                    ? `No orders found with status '${req.query.status}'`
                    : 'No orders found'
            });
        }
        
        const orders = [];
        snapshot.forEach(doc => {
            orders.push({
                id: doc.id,
                ...doc.data()
            });
        });
        
        res.json(orders);
    } catch (error) {
        console.error('Error fetching partners orders:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});



router.put('/:id', async (req, res) => {
  try {
    const partnerId = req.params.id;
    const {
      fullName,
      phoneNumber,
      address,
      vehicleType,
      status,
      email
    } = req.body;

    if (!partnerId) {
      return res.status(400).json({ error: 'Partner ID is required' });
    }

    const partnerRef = db.collection('partners').doc(partnerId);
    const doc = await partnerRef.get();

    if (!doc.exists) {
      return res.status(404).json({ error: 'Partner not found' });
    }

    const updateData = {
      updateAt: admin.firestore.FieldValue.serverTimestamp()
    };

    if (fullName) updateData.fullName = fullName;

    if (phoneNumber) {
      if (!/^\+?\d{10,15}$/.test(phoneNumber)) {
        return res.status(400).json({ error: 'Invalid phone number format' });
      }
      updateData.phoneNumber = phoneNumber;
    }

    if (address) updateData.address = address;
    if (vehicleType) updateData.vehicleType = vehicleType;

    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Invalid email format' });
      }
      updateData.email = email;
    }

    if (status) {
      updateData.status = status;
      if (status === 'approved') {
        updateData.approveAt = admin.firestore.FieldValue.serverTimestamp();
        updateData.approveBy = req.user?.email || 'system';
      }
    }

    await partnerRef.update(updateData);

    const updatedDoc = await partnerRef.get();

    return res.status(200).json({
      success: true,
      message: 'Partner updated successfully',
      partner: {
        id: updatedDoc.id,
        ...updatedDoc.data()
      }
    });

  } catch (error) {
    console.error('Error updating partner:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update partner',
      details: error.message
    });
  }
});


router.put('/:id/bank-details', async (req, res) => {
  try {
    const partnerId = req.params.id;
    const { bankDetails } = req.body;

    if (!partnerId) {
      return res.status(400).json({ error: 'Partner ID is required' });
    }

    if (!bankDetails || typeof bankDetails !== 'object') {
      return res.status(400).json({ error: 'bankDetails must be a valid object' });
    }

    const requiredBankFields = [
      'accountHolderName',
      'accountNumber',
      'bankName',
      'ifscCode'
    ];

    for (const field of requiredBankFields) {
      if (!bankDetails[field]) {
        return res.status(400).json({
          error: `${field} is required`
        });
      }
    }

    if (!/^\d{9,18}$/.test(bankDetails.accountNumber)) {
      return res.status(400).json({
        error: 'Account number must be 9-18 digits'
      });
    }

    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bankDetails.ifscCode)) {
      return res.status(400).json({
        error: 'Invalid IFSC code format'
      });
    }

    const partnerRef = db.collection('partners').doc(partnerId);
    const doc = await partnerRef.get();

    if (!doc.exists) {
      return res.status(404).json({ error: 'Partner not found' });
    }

    await partnerRef.update({
      bankDetails: bankDetails,
      updateAt: admin.firestore.FieldValue.serverTimestamp()
    });

    const updatedDoc = await partnerRef.get();

    return res.status(200).json({
      success: true,
      message: 'Bank details updated successfully',
      partner: {
        id: updatedDoc.id,
        ...updatedDoc.data()
      }
    });

  } catch (error) {
    console.error('Error updating bank details:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update bank details',
      details: error.message
    });
  }
});





router.get('/Porders', async (req, res) => {
  let { collectorId } = req.query;

  if (collectorId) {
  // Remove all spaces
  collectorId = collectorId.replace(/\s+/g, '');

  // Ensure it starts with '+'
  if (!collectorId.startsWith('+')) {
    collectorId = `+${collectorId}`;
  }
}

  // console.log("orders collectorId",collectorId)

  try {
    let query = db.collection('partners_orders');

    if (collectorId === 'null') {
      query = query.where('collectorId', '==', null);
    } else if (collectorId) {
      query = query.where('collectorId', '==', collectorId);
    }

    const snapshot = await query.get();

    // if (snapshot.empty) {
    //   return res.status(200).json({ message: 'No orders found' });
    // }

    if (snapshot.empty) {
      return res.status(200).json([]);
    }

    const orders = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    }));

   

    res.status(200).json(orders);
  } catch (err) {
    console.error('Error fetching orders:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});



router.get('/getCompletedPickups', async (req, res) => {
   let { collectorId } = req.query;

  if (collectorId) {
  // Remove all spaces
  collectorId = collectorId.replace(/\s+/g, '');

  // Ensure it starts with '+'
  if (!collectorId.startsWith('+')) {
    collectorId = `+${collectorId}`;
  }
}
  const db = admin.firestore();

  try {
    let query = db.collection('partners_orders')
      .where('status', '==', 'completed');

      // console.log("collectorId",collectorId)

    if (collectorId !== 'null') {
      query = query.where('collectorId', '==', String(collectorId));
    }

    const snapshot = await query.orderBy('updatedAt', 'desc').get();

    // console.log("collectorId",snapshot)

    if (snapshot.empty) {
      // return res.status(404).json({ message: 'No completed pickups found.' });

      return res.status(200).json({
      message: 'Completed pickups fetched successfully.',
      data: []
    });
    }

    const completedOrders = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));

    // console.log("completedOrders",completedOrders)

    res.status(200).json({
      message: 'Completed pickups fetched successfully.',
      data: completedOrders
    });
  } catch (error) {
    console.error('Error fetching completed pickups:', error);
    res.status(500).json({ message: 'Internal server error.' });
  }
});


// router.patch('/reschedulePartnerPickup', async (req, res) => {
//   const { collectorId, orderId, newPickupDate } = req.body;

//   if (!collectorId || !orderId || !newPickupDate) {
//     return res.status(400).json({ message: 'collectorId, orderId, and newPickupDate are required.' });
//   }

//   const db = admin.firestore();

//   try {
//     const partnersQuery = db.collection('partners_orders')
//       .where('collectorId', '==', String(collectorId))
//       .where('orderId', '==', orderId);

//     const partnersSnapshot = await partnersQuery.get();


//     // console.log("collectorId",collectorId,orderId)

//     if (partnersSnapshot.empty) {
//       return res.status(404).json({ message: 'No matching partner order found.' });
//     }

//     const partnerDocRef = partnersSnapshot.docs[0].ref;

//     await partnerDocRef.update({
//       'originalOrderData.pickupDate': new Date(newPickupDate),
//     });

//     const orderDocRef = db.collection('orders').doc(orderId);

//     const orderDoc = await orderDocRef.get();

//     if (!orderDoc.exists) {
//       return res.status(404).json({ message: 'Matching order not found in orders collection.' });
//     }

//     await orderDocRef.update({
//       pickupDate: new Date(newPickupDate),
//     });

//     res.status(200).json({ message: 'Pickup date rescheduled successfully' });
//   } catch (err) {
//     console.error('Error rescheduling pickup:', err);
//     res.status(500).json({ message: 'Internal server error.' });
//   }
// });

router.patch('/reschedulePartnerPickup', async (req, res) => {
  const { collectorId, orderId, newPickupDate } = req.body;

  if (!collectorId || !orderId || !newPickupDate) {
    return res.status(400).json({ message: 'collectorId, orderId, and newPickupDate are required.' });
  }

  const db = admin.firestore();

  try {
    const partnersQuery = db.collection('partners_orders')
      .where('collectorId', '==', String(collectorId))
      .where('orderId', '==', orderId);

    const partnersSnapshot = await partnersQuery.get();

    if (partnersSnapshot.empty) {
      return res.status(404).json({ message: 'No matching partner order found.' });
    }

    const partnerDocRef = partnersSnapshot.docs[0].ref;

    // Update pickup date in partners_orders
    await partnerDocRef.update({
      'originalOrderData.pickupDate': new Date(newPickupDate)
    });

    const orderDocRef = db.collection('orders').doc(orderId);
    const orderDoc = await orderDocRef.get();

    if (!orderDoc.exists) {
      return res.status(404).json({ message: 'Matching order not found in orders collection.' });
    }

    const orderData = orderDoc.data();
    const statusTimeline = orderData.statusTimeline || {};

    // Update pickup date and set/reschedule the 'rescheduled' field in statusTimeline
    await orderDocRef.update({
      pickupDate: new Date(newPickupDate),
      'statusTimeline.rescheduled': admin.firestore.Timestamp.fromDate(new Date(newPickupDate)),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return res.status(200).json({ message: 'Pickup date rescheduled and statusTimeline updated successfully.' });
  } catch (err) {
    console.error('Error rescheduling pickup:', err);
    return res.status(500).json({ message: 'Internal server error.' });
  }
});


router.get('/getOutForPickups', async (req, res) => {
  let { collectorId } = req.query;
  const db = admin.firestore();

  try {
    let query = db.collection('partners_orders')
      .where('status', '==', 'outForPickup');


      if (collectorId) {
  // Remove all spaces
  collectorId = collectorId.replace(/\s+/g, '');

  // Ensure it starts with '+'
  if (!collectorId.startsWith('+')) {
    collectorId = `+${collectorId}`;
  }
}

      console.log("collectorId",collectorId)

    if (collectorId !== 'null') {
      query = query.where('collectorId', '==', String(collectorId));
    }

    const snapshot = await query.orderBy('updatedAt', 'desc').get();

    // console.log("collectorId",snapshot)

    if (snapshot.empty) {
      // return res.status(404).json({ message: 'No completed pickups found.' });

      return res.status(200).json({
      message: 'Completed pickups fetched successfully.',
      data: []
    });
    }

    const completedOrders = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));

    // console.log("completedOrders",completedOrders)

    res.status(200).json({
      message: 'Completed pickups fetched successfully.',
      data: completedOrders
    });
  } catch (error) {
    console.error('Error fetching completed pickups:', error);
    res.status(500).json({ message: 'Internal server error.' });
  }
});


// router.patch('/markPickupReady', async (req, res) => {
//   const { collectorId, orderId } = req.body;

//   if (!collectorId || !orderId) {
//     return res.status(400).json({ message: 'collectorId and orderId are required.' });
//   }

//   const db = admin.firestore();

//   try {
//     // Find the partner order document
//     const partnersQuery = db.collection('partners_orders')
//       .where('collectorId', '==', String(collectorId))
//       .where('orderId', '==', orderId);

//     const partnersSnapshot = await partnersQuery.get();

//     if (partnersSnapshot.empty) {
//       return res.status(404).json({ message: 'No matching partner order found.' });
//     }

//     const partnerDocRef = partnersSnapshot.docs[0].ref;

//     // Update partner order status to pickupready
//     await partnerDocRef.update({
//       status: 'pickupready',
//     });

//     // Also update status in the main orders collection
//     const orderDocRef = db.collection('orders').doc(orderId);
//     const orderDoc = await orderDocRef.get();

//     if (!orderDoc.exists) {
//       return res.status(404).json({ message: 'Matching order not found in orders collection.' });
//     }

//     await orderDocRef.update({
//       status: 'pickupready',
//     });

//     res.status(200).json({ message: 'Pickup status updated to pickupready.' });
//   } catch (err) {
//     console.error('Error updating pickup status:', err);
//     res.status(500).json({ message: 'Internal server error.' });
//   }
// });


router.patch('/markPickupReady', async (req, res) => {
  const { collectorId, orderId } = req.body;

  if (!collectorId || !orderId) {
    return res.status(400).json({ message: 'collectorId and orderId are required.' });
  }

  console.log(collectorId,orderId)

  const db = admin.firestore();
  const today = new Date(); // Current date

  console.log("today",today)

  try {
    // Find the partner order
    const partnersQuery = db.collection('partners_orders')
      .where('collectorId', '==', String(collectorId))
      .where('orderId', '==', orderId);

    const partnersSnapshot = await partnersQuery.get();

    if (partnersSnapshot.empty) {
      return res.status(404).json({ message: 'No matching partner order found.' });
    }

    const partnerDocRef = partnersSnapshot.docs[0].ref;

    // Update status and pickupDate inside originalOrderData
    await partnerDocRef.update({
      status: 'pickupready',
      'originalOrderData.pickupDate': today,
    });

    // Update in orders collection as well
    const orderDocRef = db.collection('orders').doc(orderId);
    const orderDoc = await orderDocRef.get();

    if (!orderDoc.exists) {
      return res.status(404).json({ message: 'Matching order not found in orders collection.' });
    }

    await orderDocRef.update({
      status: 'pickupready',
      pickupDate: today,
    });

    res.status(200).json({ message: 'Status updated to pickupready and pickupDate set to today.' });
  } catch (err) {
    console.error('Error updating pickup status:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});



router.patch('/updatePartnerOrderStatus', upload.array('photos'), async (req, res) => {
  const {
    collectorId,
    orderId,
    newStatus,
    weight,
    additionalInfo
  } = req.body;

  if (!collectorId || !orderId || !newStatus) {
    return res.status(400).json({ message: 'collectorId, orderId, and newStatus are required.' });
  }

  const db = admin.firestore();
  const bucket = admin.storage().bucket();
  let uploadedPhotoUrls = [];

  try {
    if (newStatus === 'completed') {
      if (!weight || !additionalInfo || !req.files || req.files.length === 0) {
        return res.status(400).json({
          message: 'To mark as completed, weight, photos, and additionalInfo are required.'
        });
      }
      for (const file of req.files) {
        const fileName = `partner_photos/${Date.now()}_${file.originalname}`;
        const fileRef = bucket.file(fileName);
        const stream = fileRef.createWriteStream({
          metadata: {
            contentType: file.mimetype,
          },
        });

        await new Promise((resolve, reject) => {
          stream.on('error', reject);
          stream.on('finish', async () => {
            const publicUrl = `https://storage.googleapis.com/${bucket.name}/${fileName}`;
            uploadedPhotoUrls.push(publicUrl);
            resolve();
          });
          stream.end(file.buffer);
        });
      }
    }

    // const updateData = {
    //   status: newStatus,
    //   updatedAt: new Date(),
    // };


    const updateData = {
      status: newStatus,
      updatedAt: new Date(),
      [`statusTimeline.${newStatus}`]: new Date(),
    };

    if (newStatus === 'completed') {
      updateData.weight = weight;
      updateData.photos = uploadedPhotoUrls;
      updateData.additionalInfo = additionalInfo;
    }

    // Update partners_orders
    const partnersQuery = db.collection('partners_orders')
      .where('collectorId', '==', String(collectorId))
      .where('orderId', '==', orderId);

    const partnersSnapshot = await partnersQuery.get();

    if (partnersSnapshot.empty) {
      return res.status(404).json({ message: 'No matching partner order found.' });
    }

    const partnerDocRef = partnersSnapshot.docs[0].ref;
    await partnerDocRef.update(updateData);

    const orderDocRef = db.collection('orders').doc(orderId);
    const orderDoc = await orderDocRef.get();

    if (!orderDoc.exists) {
      return res.status(404).json({ message: 'Matching order not found in orders collection.' });
    }

    await orderDocRef.update(updateData);

    res.status(200).json({
      message: 'Order status updated successfully in both collections.',
      uploadedPhotos: uploadedPhotoUrls,
    });
  } catch (err) {
    console.error('Error updating order status:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});



router.put('/:id', async (req, res) => {
  try {
    const partnerId = req.params.id;
    const {
      fullName,
      phoneNumber,
      address,
      vehicleType,
      status,
      email
    } = req.body;

    if (!partnerId) {
      return res.status(400).json({ error: 'Partner ID is required' });
    }

    const partnerRef = db.collection('partners').doc(partnerId);
    const doc = await partnerRef.get();

    if (!doc.exists) {
      return res.status(404).json({ error: 'Partner not found' });
    }

    const updateData = {
      updateAt: admin.firestore.FieldValue.serverTimestamp()
    };

    if (fullName) updateData.fullName = fullName;

    if (phoneNumber) {
      if (!/^\+?\d{10,15}$/.test(phoneNumber)) {
        return res.status(400).json({ error: 'Invalid phone number format' });
      }
      updateData.phoneNumber = phoneNumber;
    }

    if (address) updateData.address = address;
    if (vehicleType) updateData.vehicleType = vehicleType;

    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Invalid email format' });
      }
      updateData.email = email;
    }

    if (status) {
      updateData.status = status;
      if (status === 'approved') {
        updateData.approveAt = admin.firestore.FieldValue.serverTimestamp();
        updateData.approveBy = req.user?.email || 'system';
      }
    }

    await partnerRef.update(updateData);

    const updatedDoc = await partnerRef.get();

    return res.status(200).json({
      success: true,
      message: 'Partner updated successfully',
      partner: {
        id: updatedDoc.id,
        ...updatedDoc.data()
      }
    });

  } catch (error) {
    console.error('Error updating partner:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update partner',
      details: error.message
    });
  }
});


// router.put('/:id/bank-details', async (req, res) => {
//   try {
  
//     const partnerId = req.params.id;
//     const { bankDetails } = req.body;


//     console.log("bankDetails",partnerId,bankDetails)

//     if (!partnerId) {
//       return res.status(400).json({ error: 'Partner ID is required' });
//     }

//     if (!bankDetails || typeof bankDetails !== 'object') {
//       return res.status(400).json({ error: 'bankDetails must be a valid object' });
//     }

//     console.log("bankDetails",partnerId,bankDetails)

//     const requiredBankFields = [
//       'accountHolderName',
//       'accountNumber',
//       'bankName',
//       'ifscCode'
//     ];

//     for (const field of requiredBankFields) {
//       if (!bankDetails[field]) {
//         return res.status(400).json({
//           error: `${field} is required`
//         });
//       }
//     }

//     if (!/^\d{9,18}$/.test(bankDetails.accountNumber)) {
//       return res.status(400).json({
//         error: 'Account number must be 9-18 digits'
//       });
//     }

//     if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bankDetails.ifscCode)) {
//       return res.status(400).json({
//         error: 'Invalid IFSC code format'
//       });
//     }


    

//     const partnerRef = db.collection('partners').doc(partnerId);
//     const doc = await partnerRef.get();

//     if (!doc.exists) {
//       return res.status(404).json({ error: 'Partner not found' });
//     }

//     await partnerRef.update({
//       bankDetails: bankDetails,
//       updatedAt: admin.firestore.FieldValue.serverTimestamp()
//     });

//     const updatedDoc = await partnerRef.get();

//     return res.status(200).json({
//       success: true,
//       message: 'Bank details updated successfully',
//       partner: {
//         id: updatedDoc.id,
//         ...updatedDoc.data()
//       }
//     });

//   } catch (error) {
//     console.error('Error updating bank details:', error);
//     return res.status(500).json({
//       success: false,
//       error: 'Failed to update bank details',
//       details: error.message
//     });
//   }
// });

router.put('/:id/bank-details', async (req, res) => {
  try {
    const partnerId = req.params.id;
    const { bankDetails } = req.body;

    console.log("bankDetails", partnerId, bankDetails);

    if (!partnerId) {
      return res.status(400).json({ error: 'Partner ID is required' });
    }

    if (!bankDetails || typeof bankDetails !== 'object') {
      return res.status(400).json({ error: 'bankDetails must be a valid object' });
    }

    const requiredBankFields = [
      'accountHolderName',
      'accountNumber',
      'bankName',
      'ifscCode'
    ];

    for (const field of requiredBankFields) {
      if (!bankDetails[field]) {
        return res.status(400).json({
          error: `${field} is required`
        });
      }
    }

    if (!/^\d{9,18}$/.test(bankDetails.accountNumber)) {
      return res.status(400).json({
        error: 'Account number must be 9-18 digits'
      });
    }

    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bankDetails.ifscCode)) {
      return res.status(400).json({
        error: 'Invalid IFSC code format'
      });
    }

    const partnerRef = db.collection('partners').doc(partnerId);
    const doc = await partnerRef.get();

    if (!doc.exists) {
      return res.status(404).json({ error: 'Partner not found' });
    }

    await partnerRef.update({
      bankDetails: bankDetails,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    const updatedDoc = await partnerRef.get();

    return res.status(200).json({
      success: true,
      message: 'Bank details updated successfully',
      partner: {
        id: updatedDoc.id,
        ...updatedDoc.data()
      }
    });

  } catch (error) {
    console.error('Error updating bank details:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update bank details',
      details: error.message
    });
  }
});


router.get('/getRating', async (req, res) => {
  var collectorId = req.query.collectorId;

  console.log("collectorId",collectorId)

      if (collectorId) {
      // Remove all spaces
      collectorId = collectorId.replace(/\s+/g, '');

      // Ensure it starts with '+'
      if (!collectorId.startsWith('+')) {
        collectorId = `+${collectorId}`;
      }
    }

  if (!collectorId) {
    return res.status(400).json({ error: 'Missing collectorId in query' });
  }
const  db = admin.firestore();
  try {
    const snapshot = await db.collection('partners_rating')
                             .where('collectorId', '==', collectorId)
                             .get();

    if (snapshot.empty) {
      return res.status(200).json({ averageRating: 0, ratings: [] });
    }

    let total = 0;
    let count = 0;
    const ratings = [];

    snapshot.forEach(doc => {
      const data = doc.data();
      total += data.rating;
      count++;
      ratings.push(data);
    });

    const average = parseFloat((total / count).toFixed(2));
    return res.status(200).json({ averageRating: average, ratings });
  } catch (err) {
    return res.status(500).json({ error: 'Error fetching ratings', details: err.message });
  }
});

router.post('/cancel-partner-order', upload.array('images', 5), async (req, res) => {
  const { orderId, rejectedReason } = req.body;
  const files = req.files;
  const storage = admin.storage();

  if (!orderId || !rejectedReason) {
    return res.status(400).json({ error: 'Missing orderId or rejectedReason' });
  }

  try {
    const uploadedUrls = [];

    if (files && files.length > 0) {
      const bucket = storage.bucket();

      for (const file of files) {
        const fileName = `rejectedImages/${orderId}/${uuidv4()}_${file.originalname}`;
        const fileUpload = bucket.file(fileName);

        await fileUpload.save(file.buffer, {
          metadata: {
            contentType: file.mimetype,
          },
        });

        const [url] = await fileUpload.getSignedUrl({
          action: 'read',
          expires: '03-01-2030',
        });

        uploadedUrls.push(url);
      }
    }

    // Step 1: Update partners_orders
    const snapshot = await admin.firestore()
      .collection('partners_orders')
      .where('orderId', '==', orderId)
      .get();

    if (snapshot.empty) {
      return res.status(404).json({ error: 'No partner order found for this orderId' });
    }

    const partnerOrderId = snapshot.docs[0].id;

    await admin.firestore().collection('partners_orders').doc(partnerOrderId).update({
      status: 'cancelled',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Step 2: Update orders collection
    const updateData = {
      status: 'cancelled',
      rejectedReason,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    if (uploadedUrls.length > 0) {
      updateData.rejectedImages = uploadedUrls;
    }

    await admin.firestore().collection('orders').doc(orderId).update(updateData);

    return res.status(200).json({
      message: 'Partner order cancelled and images uploaded',
      imageUrls: uploadedUrls,
    });

  } catch (err) {
    console.error('Error cancelling partner order:', err);
    return res.status(500).json({ error: 'Server error during cancellation' });
  }
});


router.post(
  "/partners_orders/add_items_to_order",
  upload.single("image"), // image field in form-data
  async (req, res) => {
    try {
      console.log("req.body",req.body)
      const { orderId, partnerOrderId, scrapType } = req.body;

      if (!orderId || !partnerOrderId || !scrapType) {
        return res.status(400).json({
          success: false,
          error: "Missing required fields: orderId, partnerOrderId, scrapType"
        });
      }

      let scrapData;
      try {
        scrapData = JSON.parse(scrapType);
      } catch (err) {
        return res.status(400).json({
          success: false,
          error: "Invalid JSON in scrapType"
        });
      }

      const quantity = parseFloat(scrapData.quantity);
      const rate = parseFloat(scrapData.ratePerKg);

      if (isNaN(quantity) || isNaN(rate)) {
        return res.status(400).json({
          success: false,
          error: "Invalid quantity or ratePerKg in scrapType."
        });
      }

      // Upload image to Firebase Storage
      let imageUrl = "";
      if (req.file) {
        const bucket = admin.storage().bucket();
        const fileName = `scrap_images/${Date.now()}_${req.file.originalname}`;
        const file = bucket.file(fileName);

        await file.save(req.file.buffer, {
          metadata: {
            contentType: req.file.mimetype
          }
        });

        await file.makePublic();
        imageUrl = file.publicUrl();
      }

      const db = admin.firestore();
      const orderRef = db.collection("orders").doc(orderId);
      const partnerOrderRef = db.collection("partners_orders").doc(partnerOrderId);
      const timestamp = admin.firestore.Timestamp.now();

      const [orderDoc, partnerOrderDoc] = await Promise.all([
        orderRef.get(),
        partnerOrderRef.get()
      ]);

      if (!orderDoc.exists || !partnerOrderDoc.exists) {
        return res.status(404).json({
          success: false,
          error: "Order or Partner order not found"
        });
      }

      const newItem = {
        scrapItemID: `scrap_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        scrapType: {
          id: scrapData.id,
          name: scrapData.name,
          ratePerKg: rate,
          category: scrapData.category,
          quantity: quantity,
          unit: scrapData.unit,
          scrapImage: imageUrl
        }
      };

      const additionalAmount = quantity * rate;

      const batch = db.batch();

      // Update orders
      batch.update(orderRef, {
        items: admin.firestore.FieldValue.arrayUnion(newItem),
        totalAmount: admin.firestore.FieldValue.increment(additionalAmount),
        updatedAt: timestamp
      });

      // Update partners_orders
      const originalData = partnerOrderDoc.data().originalOrderData || {};
      const updatedOriginalItems = [
        ...(originalData.items || []),
        newItem
      ];
      const originalAmount = originalData.totalAmount || 0;

      batch.update(partnerOrderRef, {
        updatedAt: timestamp,
        lastAddedItem: newItem,
        "originalOrderData.items": updatedOriginalItems,
        "originalOrderData.totalAmount": originalAmount + additionalAmount,
        "originalOrderData.updatedAt": timestamp
      });

      await batch.commit();

      return res.status(200).json({
        success: true,
        message: "Item added successfully with image",
        addedItem: newItem,
        additionalAmount
      });

    } catch (e) {
      console.error("Error adding item with image:", e);
      return res.status(500).json({
        success: false,
        error: "Failed to add item",
        message: e.message
      });
    }
  }
);





module.exports = router;