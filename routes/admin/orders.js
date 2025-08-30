const express = require('express');
const router = express.Router();
const admin = require('../../firebase');
const bodyParser = require('body-parser');
const { v4: uuidv4 } = require('uuid');
const db = admin.firestore();

router.use(bodyParser.json());

// 1. Enhanced Order Creation Endpoint
router.post("/create_order", async (req, res) => {
  console.log("Starting order creation process");

  try {
    const { 
      userId, 
      items, 
      isRecurring, 
      reminderEnabled,
      pickupDate,
      pickupAddress,
      notes
    } = req.body;

    console.log("Received data:", req.body);

    if (!userId || !items || !Array.isArray(items) || items.length === 0) {
      console.error("Missing or invalid fields for order creation");
      return res.status(400).json({
        success: false,
        error: "Missing required fields",
        required: ["userId", "items (non-empty array)"],
        received: {
          userId: !!userId,
          items: items?.length || 0
        }
      });
    }

    const db = admin.firestore();
    const userRef = db.collection("users").doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      console.error("User not found:", userId);
      return res.status(404).json({
        success: false,
        error: "User not found",
        userId
      });
    }

    const pickupId = `${Math.floor(100000 + Math.random() * 900000)}`;
    const timestamp = admin.firestore.Timestamp.now();
    const pickupTimestamp = pickupDate 
      ? admin.firestore.Timestamp.fromDate(new Date(pickupDate))
      : null;

    const totalAmount = items.reduce((sum, item) => {
      return sum + (parseFloat(item.quantity) * parseFloat(item.scrapType.ratePerKg));
    }, 0);

    const orderData = {
      orderId: `order_${uuidv4()}`,
      pickupId,
      userId,
      collectorId: null,
      items: items.map(item => ({
        scrapItemID: item.scrapItemID,
        scrapType: {
          id: item.scrapType.id,
          name: item.scrapType.name,
          ratePerKg: parseFloat(item.scrapType.ratePerKg)
        },
        quantity: parseFloat(item.quantity),
        images: item.images || [],
        notes: item.notes || "",
        status: item.status || "fn_bin"
      })),
      status: "pending",
      statusTimeline: {
        created: timestamp,
        scheduled: null,
        confirmed: null,
        outForPickup: null,
        completed: null,
        paymentProcessed: null
      },
      createdAt: timestamp,
      updatedAt: timestamp,
      pickupDate: pickupTimestamp,
      pickupAddress: pickupAddress || userDoc.data().address || "Not specified",
      notes: notes || "",
      isRecurring: Boolean(isRecurring),
      reminderEnabled: Boolean(reminderEnabled),
      paymentStatus: "pending",
      totalAmount,
      preparationInstructions: "Please ensure all items are properly packed and ready for pickup"
    };

    const batch = db.batch();
    const orderRef = db.collection("orders").doc(orderData.orderId);
    batch.set(orderRef, orderData);

    const binItemsRef = db.collection("bins").doc(userId).collection("items");
    const binItemsSnapshot = await binItemsRef.get();

    binItemsSnapshot.docs.forEach(doc => {
      batch.update(doc.ref, {
        status: "order_created",
        updatedAt: timestamp
      });
    });

    batch.update(userRef, {
      bin: [],
      lastOrderDate: timestamp,
      totalScrapped: admin.firestore.FieldValue.increment(
        items.reduce((sum, item) => sum + parseFloat(item.quantity), 0)
      ),
      walletAmount: admin.firestore.FieldValue.increment(totalAmount)
    });

    await batch.commit();

    console.log(`Successfully created order ${orderData.orderId} and updated bin items`);

    return res.status(201).json({
      success: true,
      message: "Order created successfully and bin items updated",
      pickupId: orderData.pickupId,
      orderData: {
        ...orderData,
        createdAt: orderData.createdAt.toDate(),
        updatedAt: orderData.updatedAt.toDate(),
        pickupDate: orderData.pickupDate?.toDate()
      }
    });

  } catch (e) {
    console.error("Critical error in order creation:", e);
    return res.status(500).json({
      success: false,
      error: "Failed to create order",
      message: e.message,
      stack: process.env.NODE_ENV === 'development' ? e.stack : undefined
    });
  }
});

// 2. Admin Approval Endpoint
// router.post("/approve_order", async (req, res) => {
//   try {
//     const { orderId, collectorId } = req.body;

//     if (!orderId || !collectorId) {
//       return res.status(400).json({ 
//         success: false,
//         error: "Missing orderId or collectorId" 
//       });
//     }

//     const db = admin.firestore();
//     const orderRef = db.collection("orders").doc(orderId);
//     const timestamp = admin.firestore.Timestamp.now();

//     await orderRef.update({
//       status: "scheduled",
//       collectorId,
//       "statusTimeline.scheduled": timestamp,
//       updatedAt: timestamp
//     });

//     res.status(200).json({
//       success: true,
//       message: "Order approved and scheduled",
//       orderId
//     });

//   } catch (e) {
//     res.status(500).json({
//       success: false,
//       error: "Failed to approve order",
//       message: e.message
//     });
//   }
// });


router.post("/approve_order", async (req, res) => {
  try {
    const { orderId, collectorId } = req.body;

    if (!orderId || !collectorId) {
      return res.status(400).json({ 
        success: false,
        error: "Missing orderId or collectorId" 
      });
    }

    const db = admin.firestore();
    const orderRef = db.collection("orders").doc(orderId);
    const timestamp = admin.firestore.Timestamp.now();

    // First get the order details
    const orderDoc = await orderRef.get();
    if (!orderDoc.exists) {
      return res.status(404).json({
        success: false,
        error: "Order not found"
      });
    }

    const orderData = orderDoc.data();

    // Update the original order
    await orderRef.update({
      status: "scheduled",
      collectorId,
      "statusTimeline.scheduled": timestamp,
      updatedAt: timestamp
    });

    // Create a record in the partners_orders collection
    const partnerOrderRef = db.collection("partners_orders").doc();
    await partnerOrderRef.set({
      orderId,
      collectorId,
      originalOrderData: orderData, // Store the complete order data
      status: "scheduled",
      createdAt: timestamp,
      updatedAt: timestamp
    });

    res.status(200).json({
      success: true,
      message: "Order approved and scheduled",
      orderId,
      partnerOrderId: partnerOrderRef.id
    });

  } catch (e) {
    res.status(500).json({
      success: false,
      error: "Failed to approve order",
      message: e.message
    });
  }
});


router.post("/reject_order", async (req, res) => {
  try {
    const { orderId, rejectedReason } = req.body;


    // console.log(req.body,orderId,rejectedReason)

    if (!orderId || !rejectedReason) {
      return res.status(400).json({ 
        success: false,
        error: "Missing orderId or rejectionReason" 
      });
    }

    const db = admin.firestore();
    const orderRef = db.collection("orders").doc(orderId);
    const timestamp = admin.firestore.Timestamp.now();

    // First get the order details
    const orderDoc = await orderRef.get();
    if (!orderDoc.exists) {
      return res.status(404).json({
        success: false,
        error: "Order not found"
      });
    }

    const orderData = orderDoc.data();

    // Update the original order
    await orderRef.update({
      status: "rejected",
      rejectedReason,
      "statusTimeline.rejected": timestamp,
      updatedAt: timestamp
    });

    

    res.status(200).json({
      success: true,
      message: "Order rejected successfully",
      orderId,
      // rejectedOrderId: rejectedOrderRef.id
    });

  } catch (e) {
    res.status(500).json({
      success: false,
      error: "Failed to reject order",
      message: e.message
    });
  }
});

// 3. Order Status Update
router.post("/update_order_status", async (req, res) => {
  try {
    const { orderId, status } = req.body;
    const validStatuses = ["confirmed", "outForPickup", "completed", "paymentProcessed"];
    
    if (!orderId || !status || !validStatuses.includes(status)) {
      return res.status(400).json({ 
        success: false,
        error: "Invalid status update request" 
      });
    }

    const db = admin.firestore();
    const orderRef = db.collection("orders").doc(orderId);
    const timestamp = admin.firestore.Timestamp.now();
    const updateData = {
      status,
      updatedAt: timestamp,
      [`statusTimeline.${status}`]: timestamp
    };

    if (status === "completed") {
      updateData.paymentStatus = "completed";
    }

    await orderRef.update(updateData);

    res.status(200).json({
      success: true,
      message: `Order status updated to ${status}`,
      orderId
    });

  } catch (e) {
    res.status(500).json({
      success: false,
      error: "Failed to update order status",
      message: e.message
    });
  }
});

// 4. Get Order Details
router.get("/order/:pickupId", async (req, res) => {
  try {
    const { pickupId } = req.params;
    const db = admin.firestore();
    const snapshot = await db.collection("orders").where("pickupId", "==", pickupId).limit(1).get();

    if (snapshot.empty) {
      return res.status(404).json({ success: false, error: "Order not found" });
    }

    const orderDoc = snapshot.docs[0];
    const orderData = orderDoc.data();

    const response = {
      pickupId: orderData.pickupId,
      items: orderData.items.map(item => ({
        name: item.scrapType.name,
        notes: item.notes,
        price: item.quantity * item.scrapType.ratePerKg
      })),
      status: orderData.status,
      statusTimeline: orderData.statusTimeline,
      collector: orderData.collectorId ? await getCollectorDetails(orderData.collectorId) : null,
      preparationInstructions: orderData.preparationInstructions,
      actions: [
        { id: "editAddress", label: "Edit Address", completed: false },
        { id: "chat", label: "Chat With Us", completed: true },
        { id: "reschedule", label: "Reschedule", completed: false },
        { id: "cancel", label: "Cancel Pickup", completed: false }
      ]
    };

    res.status(200).json({
      success: true,
      order: response
    });

  } catch (e) {
    res.status(500).json({
      success: false,
      error: "Failed to fetch order details",
      message: e.message
    });
  }
});

async function getCollectorDetails(collectorId) {
  const db = admin.firestore();
  const doc = await db.collection("partners").doc(collectorId).get();
  if (!doc.exists) return null;

  const data = doc.data();
  return {
    name: data.name,
    phone: data.phone,
    profileImage: data.profileImage
  };
}

// 5. Get All Orders
router.get("/orders", async (req, res, next) => {
  try {
    const db = admin.firestore();
    const snapshot = await db.collection("orders").get();

    if (snapshot.empty) {
      return res.status(200).json({ success: true, message: "No orders found", orders: [] });
    }

    const orders = snapshot.docs.map(doc => {
      const order = doc.data();
      return {
        id: doc.id,
        ...order,
        createdAt: order.createdAt.toDate(),
        updatedAt: order.updatedAt?.toDate(),
        pickupDate: order.pickupDate?.toDate(),
        statusTimeline: Object.fromEntries(
          Object.entries(order.statusTimeline || {}).map(([key, ts]) => [key, ts?.toDate()])
        )
      };
    });

    res.status(200).json({ success: true, count: orders.length, orders });

  } catch (error) {
    console.error("Error fetching orders:", error);
    next(error);
  }
});

// 6. Query Orders by Status
router.get("/query_orders", async (req, res, next) => {
  try {
    const { status } = req.query;
    const db = admin.firestore();
    let query = db.collection("orders");

    if (status) {
      const validStatuses = ['pending', 'approved', 'completed', 'cancelled'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          error: "Invalid status value",
          validStatuses
        });
      }
      query = query.where('status', '==', status);
    }

    const snapshot = await query.get();
    const orders = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        pickupId: data.pickupId,
        status: data.status,
        createdAt: data.createdAt.toDate(),
        items: data.items.map(item => ({
          name: item.scrapType.name,
          quantity: item.quantity,
          price: item.quantity * item.scrapType.ratePerKg
        })),
        totalAmount: data.totalAmount
      };
    });

    res.status(200).json({ success: true, count: orders.length, orders });

  } catch (error) {
    console.error("Error querying orders:", error);
    next(error);
  }
});

// 7. Get All Orders of a User
router.get("/users/:userId/orders", async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { status } = req.query;

    if (!userId) {
      return res.status(400).json({ success: false, error: "User ID is required" });
    }

    const db = admin.firestore();
    let query = db.collection("orders").where('userId', '==', userId);

    if (status) {
      const validStatuses = ['pending', 'approved', 'completed', 'cancelled'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ success: false, error: "Invalid status value", validStatuses });
      }
      query = query.where('status', '==', status);
    }

    const snapshot = await query.orderBy('createdAt', 'desc').get();
    const orders = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        orderId: doc.id,
        pickupId: data.pickupId,
        status: data.status,
        createdAt: data.createdAt.toDate(),
        pickupDate: data.pickupDate?.toDate(),
        items: data.items.map(item => ({
          name: item.scrapType.name,
          quantity: item.quantity,
          rate: item.scrapType.ratePerKg,
          total: item.quantity * item.scrapType.ratePerKg
        })),
        totalAmount: data.totalAmount,
        paymentStatus: data.paymentStatus
      };
    });

    res.status(200).json({ success: true, userId, count: orders.length, orders });

  } catch (error) {
    console.error(`Error fetching orders for user ${req.params.userId}:`, error);
    next(error);
  }
});



router.put('/orders/:id/payment', async (req, res) => {
  try {
    const { paymentStatus, paymentMode, paymentReference } = req.body;

    if (!paymentStatus || !paymentMode) {
      return res.status(400).send("Both 'paymentStatus' and 'paymentMode' are required.");
    }

    const orderRef = db.collection('orders').doc(req.params.id);

    const orderDoc = await orderRef.get();
    if (!orderDoc.exists) return res.status(404).send('Order not found');

    await orderRef.update({
      paymentStatus,
      paymentMode,
      paymentReference: paymentReference || null,
      paymentUpdatedAt: admin.firestore.Timestamp.now(),
    });

    res.status(200).send('Payment status updated successfully');
  } catch (error) {
    res.status(500).send(error.message);
}
});


router.get('/:userId/payment-details', async (req, res) => {
    try {
        const { userId } = req.params;
        
        // console.log("userId",userId)
        // Check if user exists first
        const userRef = db.collection('users').doc(userId);
        const userDoc = await userRef.get();

        if (!userDoc.exists) {
            return res.status(404).json({ 
                success: false, 
                error: "User not found" 
            });
        }

        // Get payment details from paymentDetails collection
        const paymentDetailsRef = db.collection('paymentDetails').doc(userId);
        const paymentDetailsDoc = await paymentDetailsRef.get();

        if (!paymentDetailsDoc.exists) {
            return res.status(200).json({ 
                success: true, 
                paymentDetails: {
                    qrCodeUrl: null,
                    upiId: null,
                    phoneNumber: null,
                    updatedAt: null
                } 
            });
        }

        // console.log("paymentDetailsDoc",paymentDetailsDoc)

        res.status(200).json({ 
            success: true, 
            paymentDetails: paymentDetailsDoc.data() 
        });
    } catch (error) {
        console.error("Error fetching payment details:", error);
        res.status(500).json({ 
            success: false, 
            error: "Failed to fetch payment details" 
        });
    }
});

module.exports = router;
