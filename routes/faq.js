const express = require('express');
const router = express.Router();
const admin = require('../firebase');
const db = admin.firestore();

// Get all FAQs
router.get('/', async (req, res) => {
    try {
        const faqs = [];
        const snapshot = await db.collection('faqs').orderBy('order', 'asc').get();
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
router.get('/:id', async (req, res) => {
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

// Create new FAQ (Admin only)
router.post('/', async (req, res) => {
    try {
        const { question, answer, category, order = 0, isActive = true } = req.body;
        
        if (!question || !answer) {
            return res.status(400).json({ success: false, error: 'Question and answer are required' });
        }

        const faqData = {
            question,
            answer,
            category: category || 'General',
            order: Number(order) || 0,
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

// Update FAQ (Admin only)
router.put('/:id', async (req, res) => {
    try {
        const { question, answer, category, order, isActive } = req.body;
        const updateData = { updatedAt: admin.firestore.FieldValue.serverTimestamp() };

        if (question) updateData.question = question;
        if (answer) updateData.answer = answer;
        if (category) updateData.category = category;
        if (order !== undefined) updateData.order = Number(order);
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

// Delete FAQ (Admin only)
router.delete('/:id', async (req, res) => {
    try {
        await db.collection('faqs').doc(req.params.id).delete();
        res.status(200).json({ success: true, message: 'FAQ deleted successfully' });
    } catch (error) {
        console.error('Error deleting FAQ:', error);
        res.status(500).json({ success: false, error: 'Failed to delete FAQ' });
    }
});

module.exports = router;
