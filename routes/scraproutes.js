const express = require('express');
const admin = require("../firebase");
const cors = require('cors');
const router = express.Router();
const db = admin.firestore();
const bodyParser = require('body-parser');


// Add a new scrap type
// router.post('/addScrapType', async (req, res) => {
//   const { name, description, ratePerKg } = req.body;

//   if (!name || !description || ratePerKg == null) {
//     return res.status(400).json({ error: 'All fields are required.' });
//   }

//   try {
//     await db.collection('scrap_types').add({
//       name,
//       description,
//       ratePerKg,
//       createdAt: new Date()
//     });

//     return res.status(200).json({ message: 'Scrap type added successfully.' });
//   } catch (error) {
//     console.error('Error adding scrap type:', error);
//     return res.status(500).json({ error: 'Internal server error.' });
//   }
// });


// router.post('/addScrapType', async (req, res) => {
//   console.log("req.body",req.body)
//   const { name, description, ratePerKg, category } = req.body;
//   const scrapImage = req.file;

//   if (!name || !description || ratePerKg == null || !category) {
//     return res.status(400).json({ error: 'All fields are required.' });
//   }

//   try {
//     const customId = `ST_${uuidv4().replace(/-/g, '').substring(0, 10).toUpperCase()}`;

//     let imageUrl = '';
//     if (scrapImage) {
//       // Example for Firebase Storage upload:
//       const bucket = admin.storage().bucket();
//       const file = bucket.file(`scrap_images/${customId}`);
//       await file.save(scrapImage.buffer, { contentType: scrapImage.mimetype });
//       imageUrl = await file.getSignedUrl({ action: 'read', expires: '03-09-2500' });
//       imageUrl = imageUrl[0];
//     }

//     // Create document with custom ID
//     const scrapTypeRef = db.collection('scrap_types').doc(customId);

//     const scrapTypeData = {
//       id: customId,
//       name,
//       description,
//       ratePerKg,
//       category,
//       createdAt: admin.firestore.FieldValue.serverTimestamp(),
//       updatedAt: admin.firestore.FieldValue.serverTimestamp()
//     };

//     // Add image URL if available
//     if (imageUrl) {
//       scrapTypeData.scrapImage = imageUrl;
//     }

//     await scrapTypeRef.set(scrapTypeData);

//     return res.status(201).json({
//       message: 'Scrap type added successfully.',
//       id: customId,
//       scrapType: {
//         id: customId,
//         name,
//         description,
//         ratePerKg,
//         category,
//         scrapImage: imageUrl || null
//       }
//     });
//   } catch (error) {
//     console.error('Error adding scrap type:', error);
//     return res.status(500).json({
//       error: 'Internal server error.',
//       details: error.message
//     });
//   }
// });


const multer = require('multer');

const storage = multer.memoryStorage();
const upload = multer({ storage: storage });
const { v4: uuidv4 } = require('uuid');

router.post(
  '/addScrapType',
  upload.single('scrapImage'),
  async (req, res) => {
    console.log("req.body", req.body);
    console.log("req.file", req.file);

    const { name, description, ratePerKg, category, unit  } = req.body;
    const scrapImage = req.file;

    if (!name || !description || ratePerKg == null || !category || !unit ) {
      return res.status(400).json({ error: 'All fields (name, description, ratePerKg, category) are required.' });
    }

    try {
      const customId = `ST_${uuidv4().replace(/-/g, '').substring(0, 10).toUpperCase()}`;

      let imageUrl = '';
      if (scrapImage) {
        const bucket = admin.storage().bucket();
        const fileName = `scrap_images/${customId}_${Date.now()}_${scrapImage.originalname}`;
        const file = bucket.file(fileName);

        await file.save(scrapImage.buffer, {
          contentType: scrapImage.mimetype,
          metadata: { firebaseStorageDownloadTokens: uuidv4() }
        });

        const signedUrls = await file.getSignedUrl({ action: 'read', expires: '03-09-2500' });
        imageUrl = signedUrls[0];
      }

      const db = admin.firestore();

      const scrapTypeRef = db.collection('scrap_types').doc(customId);

      const scrapTypeData = {
        id: customId,
        name,
        description,
          unit,
        ratePerKg: `${ratePerKg}`,
        category,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      };

      if (imageUrl) {
        scrapTypeData.scrapImage = imageUrl;
      }

      await scrapTypeRef.set(scrapTypeData);

      return res.status(201).json({
        message: 'Scrap type added successfully.',
        id: customId,
        scrapType: {
          id: customId,
          name,
          description,
              unit,
          ratePerKg: `${ratePerKg}`,
          category,
          scrapImage: imageUrl || null
        }
      });
    } catch (error) {
      console.error('Error adding scrap type:', error);
      return res.status(500).json({
        error: 'Internal server error.',
        details: error.message
      });
    }
  }
);





// Get all scrap types


// router.post('/addScrapType', async (req, res) => {
//   const { name, description, ratePerKg, category, unit } = req.body;
//   const scrapImage = req.file;

//   if (!name || !description || ratePerKg == null || !category || !unit) {
//     return res.status(400).json({ error: 'All fields are required.' });
//   }

//   try {
//     const customId = `ST_${uuidv4().replace(/-/g, '').substring(0, 10).toUpperCase()}`;

//     let imageUrl = '';
//     if (scrapImage) {
//       // Firebase Storage upload
//       const bucket = admin.storage().bucket();
//       const file = bucket.file(`scrap_images/${customId}`);

//       await file.save(scrapImage.buffer, {
//         contentType: scrapImage.mimetype,
//         metadata: {
//           firebaseStorageDownloadTokens: uuidv4()
//         }
//       });

//       const signedUrls = await file.getSignedUrl({
//         action: 'read',
//         expires: '03-09-2500'
//       });

//       imageUrl = signedUrls[0];
//     }

//     const scrapTypeRef = admin.firestore().collection('scrap_types').doc(customId);

//     const scrapTypeData = {
//       id: customId,
//       name,
//       description,
//       ratePerKg,
//       category,
//       unit,
//       createdAt: admin.firestore.FieldValue.serverTimestamp(),
//       updatedAt: admin.firestore.FieldValue.serverTimestamp(),
//     };

//     if (imageUrl) {
//       scrapTypeData.scrapImage = imageUrl;
//     }

//     await scrapTypeRef.set(scrapTypeData);

//     return res.status(201).json({
//       message: 'Scrap type added successfully.',
//       id: customId,
//       scrapType: {
//         id: customId,
//         name,
//         description,
//         ratePerKg,
//         unit,
//         category,
//         scrapImage: imageUrl || null
//       }
//     });
//   } catch (error) {
//     console.error('Error adding scrap type:', error);
//     return res.status(500).json({
//       error: 'Internal server error.',
//       details: error.message
//     });
//   }
// });


router.post('/getScrapTypes', async (req, res) => {
  try {
    const snapshot = await db.collection('scrap_types').orderBy('name').get();

    const scrapTypes = snapshot.docs.map(doc => ({
      docid: doc.id,
      ...doc.data()
    }));

   

    return res.status(200).json(scrapTypes);
  } catch (error) {
    console.error('Error fetching scrap types:', error);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// Get a scrap type by ID
router.get('/scrap-types/:id', async (req, res) => {
  const { id } = req.params;

  try {
    const doc = await db.collection('scrap_types').doc(id).get();

    if (!doc.exists) {
      return res.status(404).json({ error: 'Scrap type not found.' });
    }

    return res.status(200).json({ id: doc.id, ...doc.data() });
  } catch (error) {
    console.error('Error fetching scrap type:', error);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// Update a scrap type
// router.put('/scrap-types/:id', async (req, res) => {
//   const { id } = req.params;
//   const { name, description, ratePerKg } = req.body;

//   try {
//     const docRef = db.collection('scrap_types').doc(id);
//     const doc = await docRef.get();

//     if (!doc.exists) {
//       return res.status(404).json({ error: 'Scrap type not found.' });
//     }

//     await docRef.update({
//       name,
//       description,
//       ratePerKg,
//       updatedAt: new Date()
//     });

//     return res.status(200).json({ message: 'Scrap type updated successfully.' });
//   } catch (error) {
//     console.error('Error updating scrap type:', error);
//     return res.status(500).json({ error: 'Internal server error.' });
//   }
// });


router.put(
  '/scrap-types/:id',
  upload.single('scrapImage'),
  async (req, res) => {
    const { id } = req.params;

    const { name, description, ratePerKg, category,unit } = req.body;
    const scrapImage = req.file;

    if (!name || !description || ratePerKg == null || !category || !unit) {
      return res.status(400).json({ error: 'All fields (name, description, ratePerKg, category) are required.' });
    }

    try {
      const db = admin.firestore();
      const docRef = db.collection('scrap_types').doc(id);
      const doc = await docRef.get();

      if (!doc.exists) {
        return res.status(404).json({ error: 'Scrap type not found.' });
      }

      let imageUrl;
      if (scrapImage) {
        const bucket = admin.storage().bucket();
        const fileName = `scrap_images/${id}_${Date.now()}_${scrapImage.originalname}`;
        const file = bucket.file(fileName);

        await file.save(scrapImage.buffer, {
          contentType: scrapImage.mimetype,
          metadata: { firebaseStorageDownloadTokens: uuidv4() }
        });

        const signedUrls = await file.getSignedUrl({ action: 'read', expires: '03-09-2500' });
        imageUrl = signedUrls[0];
      }

      const updateData = {
        name,
        description,
        unit,
        ratePerKg: `${ratePerKg}`,
        category,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      };

      if (imageUrl) {
        updateData.scrapImage = imageUrl;
      }

      await docRef.update(updateData);

      return res.status(200).json({ message: 'Scrap type updated successfully.', updatedScrapType: updateData });
    } catch (error) {
      console.error('Error updating scrap type:', error);
      return res.status(500).json({ error: 'Internal server error.', details: error.message });
    }
  }
);

// Delete a scrap type
router.delete('/scrap-types/:id', async (req, res) => {
  const { id } = req.params;
  console.log("id",id)
  try {
    // const docRef = db.collection('scrap_types').doc(id);
    const docRef = db.collection('scrap_types').doc(id);
    const doc = await docRef.get();

   

    if (!doc.exists) {
      return res.status(404).json({ error: 'Scrap type not found.' });
    }

    await docRef.delete();
    return res.status(200).json({ message: 'Scrap type deleted successfully.' });
  } catch (error) {
    console.error('Error deleting scrap type:', error);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});





const app = express();
app.use(cors());
app.use(bodyParser.json());

const scrapCategoriesRef = db.collection('scrap_categories');

router.post('/scrap_categories', async (req, res) => {
  try {
    const { cat_name } = req.body;
    if (!cat_name) return res.status(400).send('cat_name is required');

    const docRef = await scrapCategoriesRef.add({ cat_name });
    res.status(201).send({ id: docRef.id });
  } catch (error) {
    res.status(500).send(error.message);
  }
});

router.get('/scrap_categories', async (req, res) => {
  try {
     console.log("data")
    const snapshot = await scrapCategoriesRef.get();
    const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    res.status(200).send(data);
  } catch (error) {
    res.status(500).send(error.message);
  }
});

router.get('/scrap_categories/:id', async (req, res) => {
  try {
    const doc = await scrapCategoriesRef.doc(req.params.id).get();
    if (!doc.exists) return res.status(404).send('Category not found');
    res.status(200).send({ id: doc.id, ...doc.data() });
  } catch (error) {
    res.status(500).send(error.message);
  }
});

router.put('/scrap_categories/:id', async (req, res) => {
  try {
    const { cat_name } = req.body;
    if (!cat_name) return res.status(400).send('cat_name is required');

    await scrapCategoriesRef.doc(req.params.id).update({ cat_name });
    res.status(200).send('Updated successfully');
  } catch (error) {
    res.status(500).send(error.message);
  }
});

router.delete('/scrap_categories/:id', async (req, res) => {
  try {
    await scrapCategoriesRef.doc(req.params.id).delete();
    res.status(200).send('Deleted successfully');
  } catch (error) {
    res.status(500).send(error.message);
  }
});

module.exports = router;
