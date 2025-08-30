const express = require('express');
const router = express.Router();
const admin = require("../firebase");
const db = admin.firestore();
const fs = require('fs');
const path = require('path');
const multer = require('multer');


const bucket = admin.storage().bucket();
const upload = multer({ storage: multer.memoryStorage() });

async function deleteFileFromStorage(fileUrl) {
  if (!fileUrl) return;
  
  try {
    // Extract file path from URL
    const baseUrl = `https://storage.googleapis.com/${bucket.name}/`;
    if (fileUrl.startsWith(baseUrl)) {
      const filePath = fileUrl.replace(baseUrl, '');
      const file = bucket.file(decodeURIComponent(filePath));
      await file.delete();
    }
  } catch (error) {
    console.error('Error deleting file:', error);
    throw error;
  }
}

// Campaign Enquiry Endpoints
router.post('/addEnquiry', async (req, res) => {
  try {
    const {
      apartmentName,
      apartmentType,
      personInCharge,
      contactNumber,
      extraInfo
    } = req.body;

    if (!apartmentName || !apartmentType || !personInCharge || !contactNumber) {
      return res.status(400).json({ message: 'Missing required fields' });
    }

    // Generate random 8-character alphanumeric ID
    const enquiryId = Math.random().toString(36).substring(2, 10).toUpperCase();

    const newEnquiry = {
      enquiryId, // Add the generated ID to the document
      apartmentName,
      apartmentType,
      personInCharge,
      contactNumber,
      extraInfo: extraInfo || '',
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    };

    // Add document with auto-generated Firestore ID but store our custom ID in the data
    const docRef = await db.collection('campaignEnquiry').add(newEnquiry);
    
    return res.status(201).json({ 
      message: 'Enquiry submitted successfully',
      enquiryId: enquiryId // Return our custom ID instead of Firestore's
    });
  } catch (error) {
    console.error('Error adding campaign enquiry:', error);
    return res.status(500).json({ error: error.message });
  }
});

router.get('/getEnquiries', async (req, res) => {
  try {
    const snapshot = await db.collection('campaignEnquiry')
      .orderBy('createdAt', 'desc')
      .get();

    if (snapshot.empty) {
      return res.status(200).json({ message: 'No enquiries found', enquiries: [] });
    }

    const enquiries = [];
    snapshot.forEach(doc => {
      enquiries.push({
        // Include both Firestore's doc.id and our custom enquiryId
        firestoreId: doc.id,
        ...doc.data()
      });
    });


    return res.status(200).json({ enquiries });
  } catch (error) {
    console.error('Error fetching enquiries:', error);
    return res.status(500).json({ error: error.message });
  }
});

router.post('/delete-enquiry', async (req, res) => {
  try {
    const { enquiryId } = req.body; // Get our custom ID from request body

    if (!enquiryId) {
      return res.status(400).json({ error: 'Enquiry ID is required' });
    }

    // Query to find document with our custom ID
    const snapshot = await db.collection('campaignEnquiry')
      .where('enquiryId', '==', enquiryId)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return res.status(404).json({ error: 'Enquiry not found' });
    }

    // Delete the document using Firestore's ID
    const docId = snapshot.docs[0].id;
    await db.collection('campaignEnquiry').doc(docId).delete();

    return res.status(200).json({ 
      success: true,
      message: 'Enquiry deleted successfully',
      deletedEnquiryId: enquiryId
    });
  } catch (error) {
    console.error('Error deleting enquiry:', error);
    return res.status(500).json({ 
      error: 'Deletion failed',
      details: error.message 
    });
  }
});

router.post('/updateEnquiryStatus/:enquiryId', async (req, res) => {
  try {
    const { enquiryId } = req.params;
    const { status, latitude, longitude, reason, apartmentName } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Status must be either "approved" or "rejected"' });
    }

    const snapshot = await db.collection('campaignEnquiry')
      .where('enquiryId', '==', enquiryId)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return res.status(404).json({ message: 'Enquiry not found' });
    }

    const doc = snapshot.docs[0];

    const updateData = {
      status,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    if (status === 'approved') {
      if (!latitude || !longitude) {
        return res.status(400).json({ message: 'Latitude and longitude are required for approval' });
      }
      updateData.location = new admin.firestore.GeoPoint(parseFloat(latitude), parseFloat(longitude));
      updateData.approvedAt = admin.firestore.FieldValue.serverTimestamp();
      
      // Store apartment name if provided
      if (apartmentName) {
        updateData.apartmentName = apartmentName;
      }
    }

    if (status === 'rejected') {
      updateData.rejectedAt = admin.firestore.FieldValue.serverTimestamp();
      updateData.rejectionReason = reason || "No reason provided";
    }

    await doc.ref.update(updateData);

    return res.status(200).json({
      message: `Enquiry ${status} successfully`,
      enquiryId
    });

  } catch (error) {
    console.error('Error updating campaign enquiry status:', error);
    return res.status(500).json({ error: error.message });
  }
});

router.post('/updateEnquiryLocation/:enquiryId', async (req, res) => {
  try {
    const { enquiryId } = req.params;
    const { latitude, longitude, apartmentName } = req.body;

    if (!latitude || !longitude) {
      return res.status(400).json({ message: 'Latitude and longitude are required' });
    }

    const snapshot = await db.collection('campaignEnquiry')
      .where('enquiryId', '==', enquiryId)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return res.status(404).json({ message: 'Enquiry not found' });
    }

    const doc = snapshot.docs[0];

    const updateData = {
      location: new admin.firestore.GeoPoint(parseFloat(latitude), parseFloat(longitude)),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };
    
    // Store apartment name if provided
    if (apartmentName) {
      updateData.apartmentName = apartmentName;
    }

    await doc.ref.update(updateData);

    return res.status(200).json({
      message: 'Location updated successfully',
      enquiryId
    });

  } catch (error) {
    console.error('Error updating location:', error);
    return res.status(500).json({ error: error.message });
  }
});


//--------------------------------------------------------------------------------

// Bulk Scrap Enquiry Endpoints
router.post('/submit-bulk-enquiry', upload.single('scrap'), async (req, res) => {
  try {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type');

    const {
      name,
      company,
      behalfCompany,
      contact,
      origin,
      description,
      quantity,
    } = req.body;

    if (!name || !contact || !origin || !description || !quantity) {
      return res.status(400).json({ 
        error: 'Missing required fields',
        required: ['name', 'contact', 'origin', 'description', 'quantity']
      });
    }

    if (!/^\d{10}$/.test(contact)) {
      return res.status(400).json({ error: 'Contact number must be 10 digits' });
    }

    let fileUrl = null;
    let filePath = null; // Store file path for potential deletion later
    if (req.file) {
      try {
        const file = req.file;
        const fileName = `scrap-images/${Date.now()}_${file.originalname}`;
        filePath = fileName;
        const blob = bucket.file(fileName);
        const blobStream = blob.createWriteStream({
          resumable: false,
          metadata: {
            contentType: file.mimetype
          }
        });

        blobStream.end(file.buffer);

        await new Promise((resolve, reject) => {
          blobStream.on('finish', resolve);
          blobStream.on('error', reject);
        });

        await blob.makePublic();
        fileUrl = blob.publicUrl();
      } catch (uploadErr) {
        console.error('File upload error:', uploadErr);
        return res.status(500).json({ error: 'File upload failed' });
      }
    }

    // Generate 8-character alphanumeric ID
    const enquiryId = Math.random().toString(36).substring(2, 10).toUpperCase();

    const data = {
      enquiryId, // Add our custom ID
      type: 'bulk',
      name,
      company: company || null,
      behalfCompany: behalfCompany || null,
      contact,
      origin,
      description,
      quantity,
      imageUrl: fileUrl,
      filePath: filePath, // Store file path for deletion
      status: 'pending',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    const docRef = await db.collection('bulkEnquiries').add(data);
    
    return res.status(200).json({ 
      success: true,
      message: 'Bulk enquiry submitted successfully',
      enquiryId: enquiryId // Return our custom ID
    });
  } catch (err) {
    console.error('Error submitting bulk enquiry:', err);
    return res.status(500).json({ 
      error: 'Submission failed',
      details: err.message 
    });
  }
});

router.get('/get-bulk-enquiries', async (req, res) => {
  try {
    const { status, sortBy = 'createdAt', sortOrder = 'desc' } = req.query;

    let query = db.collection('bulkEnquiries');

    if (status && ['pending', 'approved', 'rejected'].includes(status)) {
      query = query.where('status', '==', status);
    }

    query = query.orderBy(sortBy, sortOrder);

    const snapshot = await query.get();

    if (snapshot.empty) {
      return res.status(200).json({ 
        message: 'No bulk enquiries found',
        enquiries: [] 
      });
    }

    const enquiries = [];
    snapshot.forEach(doc => {
      const enquiry = doc.data();
      enquiries.push({
        firestoreId: doc.id, // Firestore's auto ID
        ...enquiry,
        createdAt: enquiry.createdAt?.toDate().toISOString(),
        updatedAt: enquiry.updatedAt?.toDate().toISOString()
      });
    });

    return res.status(200).json({ 
      success: true,
      enquiries 
    });
  } catch (err) {
    console.error('Error fetching bulk enquiries:', err);
    return res.status(500).json({ 
      success: false,
      error: 'Failed to fetch enquiries',
      details: err.message 
    });
  }
});

// router.post('/update-bulk-enquiry-status', async (req, res) => {
//   try {
//     const { enquiryId, status } = req.body;

//     // Validation
//     if (!enquiryId || !status) {
//       return res.status(400).json({
//         error: 'Missing required fields',
//         required: ['enquiryId', 'status']
//       });
//     }

//     if (!['pending', 'approved', 'rejected'].includes(status)) {
//       return res.status(400).json({ 
//         error: 'Invalid status',
//         validStatuses: ['pending', 'approved', 'rejected']
//       });
//     }

//     // Find document by custom enquiryId
//     const snapshot = await db.collection('bulkEnquiries')
//       .where('enquiryId', '==', enquiryId)
//       .limit(1)
//       .get();

//     if (snapshot.empty) {
//       return res.status(404).json({ error: 'Bulk enquiry not found' });
//     }

//     const doc = snapshot.docs[0];
    
//     // Update status and timestamp
//     await db.collection('bulkEnquiries').doc(doc.id).update({
//       status,
//       updatedAt: admin.firestore.FieldValue.serverTimestamp()
//     });

//     return res.status(200).json({
//       success: true,
//       message: 'Bulk enquiry status updated successfully',
//       enquiryId,
//       newStatus: status
//     });
//   } catch (error) {
//     console.error('Error updating bulk enquiry status:', error);
//     return res.status(500).json({
//       success: false,
//       error: 'Failed to update status',
//       details: error.message
//     });
//   }
// });

router.post('/delete-bulk-enquiry', async (req, res) => {
  try {
    const { enquiryId } = req.body;

    console.log("enquiryId",enquiryId)

    if (!enquiryId) {
      return res.status(400).json({ error: 'Enquiry ID is required' });
    }

    // Find document by custom enquiryId
    const snapshot = await db.collection('bulkEnquiries')
      .where('enquiryId', '==', enquiryId)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return res.status(404).json({ error: 'Enquiry not found' });
    }



    const doc = snapshot.docs[0];
    const data = doc.data();

    console.log("doc",doc,data)

    // Delete associated file if exists
    if (data.filePath) {
      try {
        await bucket.file(data.filePath).delete();
      } catch (fileErr) {
        console.error('Error deleting file:', fileErr);
      }
    }

    await db.collection('bulkEnquiries').doc(doc.id).delete();

    return res.status(200).json({ 
      success: true,
      message: 'Bulk enquiry deleted successfully',
      deletedEnquiryId: enquiryId
    });
  } catch (error) {
    console.error('Error deleting bulk enquiry:', error);
    return res.status(500).json({ 
      error: 'Deletion failed',
      details: error.message 
    });
  }
});

//--------------------------------------------------------------------------------------------
// Scrap Buyer Enquiry Endpoints
router.post('/submit-buyer-enquiry', upload.single('file'), async (req, res) => {
  try {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type');

    const {
      name,
      company,
      behalfCompany,
      contact,
      designation,
      scrapType,
      description
    } = req.body;

    if (!name || !contact || !scrapType) {
      return res.status(400).json({ 
        error: 'Missing required fields',
        required: ['name', 'contact', 'scrapType']
      });
    }

    if (!/^\d{10}$/.test(contact)) {
      return res.status(400).json({ error: 'Contact number must be 10 digits' });
    }

    let fileUrl = null;
    let filePath = null; // Store file path for potential deletion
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
        return res.status(500).json({ error: 'File upload failed' });
      }
    }

    // Generate 8-character alphanumeric ID
    const enquiryId = Math.random().toString(36).substring(2, 10).toUpperCase();

    const data = {
      enquiryId, // Our custom ID
      type: 'buyer',
      name,
      company: company || null,
      behalfCompany: behalfCompany || null,
      contact,
      designation: designation || null,
      scrapType,
      description: description || null,
      fileUrl,
      filePath, // Store file path for deletion
      status: 'pending',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    const docRef = await db.collection('buyerEnquiry').add(data);
    
    return res.status(200).json({ 
      success: true,
      message: 'Buyer enquiry submitted successfully',
      enquiryId: enquiryId, // Return our custom ID
      fileUrl: fileUrl || null
    });
  } catch (err) {
    console.error('Error submitting buyer enquiry:', err);
    return res.status(500).json({ 
      error: 'Submission failed',
      details: err.message 
    });
  }
});

router.get('/get-buyer-enquiries', async (req, res) => {
  try {
    const { 
      status, 
      scrapType,
      sortBy = 'createdAt', 
      sortOrder = 'desc',
      limit = 20,
      page = 1
    } = req.query;

    let query = db.collection('buyerEnquiry');

    if (status && ['pending', 'approved', 'rejected'].includes(status)) {
      query = query.where('status', '==', status);
    }

    if (scrapType) {
      query = query.where('scrapType', '==', scrapType);
    }

    query = query.orderBy(sortBy, sortOrder);

    const pageNumber = parseInt(page);
    const limitNumber = parseInt(limit);
    const offset = (pageNumber - 1) * limitNumber;
    
    const totalSnapshot = await query.count().get();
    const totalCount = totalSnapshot.data().count;
    const totalPages = Math.ceil(totalCount / limitNumber);

    query = query.limit(limitNumber).offset(offset);

    const snapshot = await query.get();

    const enquiries = [];
    snapshot.forEach(doc => {
      const enquiry = doc.data();
      enquiries.push({
        firestoreId: doc.id, // Firestore's auto ID
        ...enquiry,
        createdAt: enquiry.createdAt?.toDate().toISOString(),
        updatedAt: enquiry.updatedAt?.toDate().toISOString()
      });
    });

    return res.status(200).json({
      success: true,
      data: {
        enquiries,
        pagination: {
          totalItems: totalCount,
          totalPages,
          currentPage: pageNumber,
          itemsPerPage: limitNumber
        }
      }
    });
  } catch (err) {
    console.error('Error fetching buyer enquiries:', err);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch enquiries',
      details: err.message
    });
  }
});


router.get('/get-buyer-enquiry/:id', async (req, res) => {
  try {

    
    const { id } = req.params;
    



    if (!id) {
      return res.status(400).json({
        success: false,
        error: 'Missing enquiry ID in request parameters.'
      });
    }

    const docRef = db.collection('buyerEnquiry').doc(id);
    const docSnapshot = await docRef.get();

    if (!docSnapshot.exists) {
      return res.status(404).json({
        success: false,
        error: 'Enquiry not found with the given ID.'
      });
    }

  

    const enquiry = docSnapshot.data();

    // console.log("enquiry",enquiry)

    return res.status(200).json({
      success: true,
      data: {
        enquiry: {
          firestoreId: docSnapshot.id,
          ...enquiry,
          createdAt: enquiry.createdAt?.toDate().toISOString(),
          updatedAt: enquiry.updatedAt?.toDate().toISOString()
        }
      }
    });
  } catch (err) {
    console.error('Error fetching specific enquiry:', err);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch enquiry',
      details: err.message
    });
  }
});


router.post('/delete-buyer-enquiry', async (req, res) => {
  try {
    const { enquiryId } = req.body;

    if (!enquiryId) {
      return res.status(400).json({ error: 'Enquiry ID is required' });
    }

    // Find document by custom enquiryId
    const snapshot = await db.collection('buyerEnquiry')
      .where('enquiryId', '==', enquiryId)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return res.status(404).json({ error: 'Enquiry not found' });
    }

    const doc = snapshot.docs[0];
    const data = doc.data();

    // Delete associated file if exists
    if (data.filePath) {
      try {
        await bucket.file(data.filePath).delete();
      } catch (fileErr) {
        console.error('Error deleting file:', fileErr);
        // Continue with deletion even if file deletion fails
      }
    }

    // Delete the document using Firestore ID
    await db.collection('buyerEnquiry').doc(doc.id).delete();

    return res.status(200).json({ 
      success: true,
      message: 'Buyer enquiry deleted successfully',
      deletedEnquiryId: enquiryId
    });
  } catch (error) {
    console.error('Error deleting buyer enquiry:', error);
    return res.status(500).json({ 
      error: 'Deletion failed',
      details: error.message 
    });
  }
});


// router.post('/update-buyer-enquiry-status', async (req, res) => {
//   try {
//     const { enquiryId, status } = req.body;

//     console.log("req.body",req.body)

//     if (!enquiryId || !status) {
//       return res.status(400).json({
//         error: 'Missing required fields',
//         required: ['enquiryId', 'status']
//       });
//     }

//     if (!['pending', 'approved', 'rejected'].includes(status)) {
//       return res.status(400).json({ 
//         error: 'Invalid status',
//         validStatuses: ['pending', 'approved', 'rejected']
//       });
//     }

//     // Find document by custom enquiryId
//     const snapshot = await db.collection('buyerEnquiry')
//       .where('enquiryId', '==', enquiryId)
//       .limit(1)
//       .get();

//     if (snapshot.empty) {
//       return res.status(404).json({ error: 'Enquiry not found' });
//     }

//     const doc = snapshot.docs[0];
    
//     // Update status and updatedAt timestamp
//     await db.collection('buyerEnquiry').doc(doc.id).update({
//       status,
//       updatedAt: admin.firestore.FieldValue.serverTimestamp()
//     });

//     return res.status(200).json({
//       success: true,
//       message: 'Enquiry status updated successfully',
//       enquiryId,
//       newStatus: status
//     });
//   } catch (error) {
//     console.error('Error updating enquiry status:', error);
//     return res.status(500).json({
//       success: false,
//       error: 'Failed to update status',
//       details: error.message
//     });
//   }
// });


router.post('/update-buyer-enquiry-status', async (req, res) => {
  try {
    const { enquiryId, status, rejectionReason } = req.body;

    console.log("req.body", req.body);

    if (!enquiryId || !status) {
      return res.status(400).json({
        error: 'Missing required fields',
        required: ['enquiryId', 'status']
      });
    }

    if (!['pending', 'approved', 'rejected'].includes(status)) {
      return res.status(400).json({ 
        error: 'Invalid status',
        validStatuses: ['pending', 'approved', 'rejected']
      });
    }

    if (status === 'rejected' && !rejectionReason) {
      return res.status(400).json({
        error: 'Rejection reason is required when status is rejected',
        required: ['rejectionReason']
      });
    }

    const snapshot = await db.collection('buyerEnquiry')
      .where('enquiryId', '==', enquiryId)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return res.status(404).json({ error: 'Enquiry not found' });
    }

    const doc = snapshot.docs[0];
    const updateData = {
      status,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    if (status === 'rejected') {
      updateData.rejectionReason = rejectionReason;
      updateData.rejectedAt = admin.firestore.FieldValue.serverTimestamp();
    }

    if (status === 'approved') {
      updateData.rejectionReason = null;
      updateData.approvedAt = admin.firestore.FieldValue.serverTimestamp();
    }

    await db.collection('buyerEnquiry').doc(doc.id).update(updateData);

    return res.status(200).json({
      success: true,
      message: 'Enquiry status updated successfully',
      enquiryId,
      newStatus: status,
      ...(status === 'rejected' && { rejectionReason })
    });

  } catch (error) {
    console.error('Error updating enquiry status:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update status',
      details: error.message
    });
  }
});



router.post('/update-bulk-enquiry-status', upload.single('agreement'), async (req, res) => {
  try {
    const { enquiryId, status, rejectionReason } = req.body;
    const agreementFile = req.file;

    if (!enquiryId || !status) {
      return res.status(400).json({
        error: 'Missing required fields',
        required: ['enquiryId', 'status']
      });
    }

    if (!['pending', 'approved', 'rejected'].includes(status)) {
      return res.status(400).json({ 
        error: 'Invalid status',
        validStatuses: ['pending', 'approved', 'rejected']
      });
    }

    if (status === 'rejected' && !rejectionReason) {
      return res.status(400).json({
        error: 'Rejection reason is required for rejected status'
      });
    }

    if (status === 'approved' && !agreementFile) {
      return res.status(400).json({
        error: 'Agreement file is required for approved status'
      });
    }

    const snapshot = await db.collection('bulkEnquiries')
      .where('enquiryId', '==', enquiryId)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return res.status(404).json({ error: 'Bulk enquiry not found' });
    }

    const doc = snapshot.docs[0];
    const updateData = {
      status,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    if (status === 'rejected') {
      updateData.rejectionReason = rejectionReason;
      updateData.agreementUrl = null;
      updateData.agreementFileName = null;
    }

    if (status === 'approved') {
      const bucket = admin.storage().bucket();
      const fileName = `agreements/${enquiryId}-${Date.now()}-${agreementFile.originalname}`;
      const file = bucket.file(fileName);

      await file.save(agreementFile.buffer, {
        metadata: {
          contentType: agreementFile.mimetype
        }
      });

      const [url] = await file.getSignedUrl({
        action: 'read',
        expires: '03-09-2491' // Far future date
      });

      updateData.agreementUrl = url;
      updateData.agreementFileName = agreementFile.originalname;
      updateData.rejectionReason = null;
    }

    if (status === 'pending') {
      updateData.rejectionReason = null;
      updateData.agreementUrl = null;
      updateData.agreementFileName = null;
    }

    await db.collection('bulkEnquiries').doc(doc.id).update(updateData);

    return res.status(200).json({
      success: true,
      message: 'Bulk enquiry status updated successfully',
      enquiryId,
      newStatus: status,
      ...(status === 'rejected' && { rejectionReason }),
      ...(status === 'approved' && { 
        agreementUrl: updateData.agreementUrl,
        agreementFileName: updateData.agreementFileName
      })
    });
  } catch (error) {
    console.error('Error updating bulk enquiry status:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update status',
      details: error.message
    });
  }
}); 

module.exports = router;
