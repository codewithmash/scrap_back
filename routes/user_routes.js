const express = require("express");
const router = express.Router();
const admin = require("../firebase");
const nodemailer = require("nodemailer");
const bcrypt = require('bcrypt'); 
const saltRounds = 10;
const { OAuth2Client } = require("google-auth-library");
const client = new OAuth2Client("729103709945-mnsfpogikq7o3q6luq6oj8619m2icrba.apps.googleusercontent.com");
const multer = require("multer");


const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: "codewithmash@gmail.com",
    pass: "zkxmcecbabhfummq", // Use app password
  },
});

router.post("/sign_up_mail_phone", async (req, res) => {
  console.log("Now the user is signing up");

  try {
    const {
      name,
      email,
      phone,
      referral_code,
      is_mail_user,
      is_verified,
    } = req.body;

    if (!email && !phone) {
      return res.status(400).json({ error: "Email or phone required" });
    }

    const db = admin.firestore();
    const userId = is_mail_user ? email : phone;

    const userRef = db.collection("users").doc(userId);
    const userDoc = await userRef.get();

    if (userDoc.exists) {
      return res.status(400).json({ error: "User already exists" });
    }

    // Save user details in "users" collection
    await userRef.set(
      {
        name,
        email,
        phone,
        referral_code,
        is_mail_user,
        is_verified,
        wallet_amount: 0,
        orders: [],
        savedAdress: [],
        totalScrapped: 0,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    res.status(200).json({ message: "User Signed Up Successfully" });

  } catch (e) {
    console.error("Error in sign up:", e);
    res.status(500).json({ error: "Internal Server Error Occurred" });
  }
});

router.post("/send_otp",async (req, res) => {

    const {email, name} = req.body;
    console.log("sending an otp");
    // Email flow - generate OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 mins
  try{
    const db = admin.firestore();
    // Save OTP to Firestore
    await db.collection('emailOtps').doc(email).set({
      otp,
      expiresAt,
    });
    
    // Send email
    const mailOptions = {
      from: 'Scrap It Scrapit@gmail.com',
      to: email,
      subject: 'ScrapIt OTP Authentication',
      text: `Hello ${name || ''},\n\nYour OTP is ${otp}. It is valid for 5 minutes.\n\nThanks,\nScrap It Team`,
    };

    console.log("Sending main means Sent otp");
    await transporter.sendMail(mailOptions);
    res.status(200).json({ message: 'OTP sent to email' });
  }
  catch(e){
    console.log("getting error");
    console.log(e);
    res.status(500).json({error: "Internal Server Error Occure"})
  }
} 
);

router.post('/setDoor', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  try {
    const db = admin.firestore();
    const currentUserRef = db.collection('users').doc(email);
    const currentUserDoc = await currentUserRef.get();

    if (!currentUserDoc.exists) {
      console.log("The current user does not exist");
      return res.status(400).json({ error: 'User not found' });
    }

    // Hash the password before storing
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    await currentUserRef.update({ password: hashedPassword });
    console.log('Password updated in Firestore');

    let userRecord;
    try {
      userRecord = await admin.auth().getUserByEmail(email);
      console.log('User already exists in Firebase Auth:', userRecord.uid);
    } catch (error) {
      if (error.code === 'auth/user-not-found') {
        userRecord = await admin.auth().createUser({
          email: email,
          emailVerified: true,
          password: password,
          displayName: "ScrapUser",
          disabled: false,
        });
        console.log('Successfully created new user in Firebase Auth:', userRecord.uid);
      } else {
        throw error;
      }
    }

    return res.status(200).json({ message: 'Password updated and Firebase user set successfully' });

  } catch (error) {
    console.error('Error in /setDoor:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.post("/loginEmail", async (req, res) => {
  console.log("Attempting login...");

  try {
    const { email, password } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const db = admin.firestore();
    const currentUserRef = db.collection('users').doc(email);
    const currentUserDoc = await currentUserRef.get();

    if (!currentUserDoc.exists) {
      console.log("User does not exist");
      return res.status(400).json({ error: 'User not found' });
    }

    const userData = currentUserDoc.data();

    // Check if password field exists
    if (!userData.password) {
      return res.status(400).json({ error: 'Password not set for this user' });
    }

    const passwordMatch = await bcrypt.compare(password, userData.password);

    if (!passwordMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Optional: Generate and send a token here if using JWT
    // const token = jwt.sign({ email }, SECRET_KEY, { expiresIn: '1h' });

    return res.status(200).json({
      message: 'Login successful',
      // token, // uncomment if JWT is used
    });
  } catch (error) {
    console.error('Error during login:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/verify_email_otp', async (req, res) => {

  console.log("Now verifying the otp");
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({ error: 'Email and OTP are required' });
    }

    const db = admin.firestore();
    const otpDocRef = db.collection('emailOtps').doc(email);
    const otpDoc = await otpDocRef.get();

    if (!otpDoc.exists) {
      return res.status(400).json({ error: 'No OTP found for this email' });
    }

    const data = otpDoc.data();

    // Check if expired
    if (Date.now() > data.expiresAt) {

      console.log(" the otp has been expired");
      return res.status(400).json({ error: 'OTP has expired' });
    }

    // Check OTP match
    if (data.otp !== otp) {
            console.log(" the otp is invalid not matching");
      return res.status(400).json({ error: 'Invalid OTP' });
    }
    // OTP is valid - delete the OTP document
    await otpDocRef.delete();
    return res.status(200).json({ message: 'OTP verified successfully' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
});

// The google signIn
router.post("/google_sign", async (req, res) => {
  const { idToken } = req.body;

  if (!idToken) {
    return res.status(400).json({ error: "Google ID token is required" });
  }

  try {
    // 1. Verify Google Token
    const ticket = await client.verifyIdToken({
      idToken,
      audience: "729103709945-mnsfpogikq7o3q6luq6oj8619m2icrba.apps.googleusercontent.com", // Replace with your Google Client ID
    });

    const payload = ticket.getPayload();
    const { email, name, picture } = payload;

    if (!email) {
      return res.status(400).json({ error: "Email not found in Google token" });
    }

    const db = admin.firestore();
    const userRef = db.collection("users").doc(email);
    const userDoc = await userRef.get();

    // 2. Create user if not exists
    if (!userDoc.exists) {
      await userRef.set({
        name: name || "",
        email,
        phone: email,
        referral_code: "",
        is_mail_user: true,
        is_verified: true,
        auth_provider: "google",
        profile_picture: picture || "",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    // 3. Get full user data
    const updatedDoc = await userRef.get();
    const userData = updatedDoc.data();

    return res.status(200).json({
      message: "Google Sign-In successful",
      user: userData,
    });

  } catch (error) {
    console.error("Google Sign-In error:", error);
    return res.status(500).json({ error: "Failed to verify Google token" });
  }
});


router.post('/userStats', async (req, res) => {
    const email = req.body;
  try {
     if (!email) {
      return res.status(400).json({error : "Invalid Input"});
    }

    const docRef = db.collection("users").doc(email);
    const docSnap = await docRef.get();

    if (!docSnap.exists) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.status(200).json({ data: docSnap.data() });
  } catch (error) {

    console.error("Error fetching user:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/save-address", async (req, res) => {
  try {
    const {
      userId,        // email or phone  // true or false
      address        // entire address object from Flutter
    } = req.body;

    if (!userId || !address) {
      return res.status(400).json({ error: "userId and address are required" });
    }

    const db = admin.firestore();
    const docId = userId;
    const userRef = db.collection("users").doc(docId);

    const userDoc = await userRef.get();
    if (!userDoc.exists) {
      return res.status(404).json({ error: "User not found" });
    }

    await userRef.update({
      savedAdress: admin.firestore.FieldValue.arrayUnion(address)
    });

    res.status(200).json({ message: "Address saved successfully" });
  } catch (error) {
    console.error("Error saving address:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});


router.post("/delete-address", async (req, res) => {
  try {
    const {
      userId,    // email or phone
      address    // entire address object from Flutter
    } = req.body;

    if (!userId || !address) {
      return res.status(400).json({ error: "userId and address are required" });
    }

    const db = admin.firestore();
    const docId = userId;
    const userRef = db.collection("users").doc(docId);

    const userDoc = await userRef.get();
    if (!userDoc.exists) {
      return res.status(404).json({ error: "User not found" });
    }

    await userRef.update({
      savedAdress: admin.firestore.FieldValue.arrayRemove(address)
    });

    res.status(200).json({ message: "Address deleted successfully" });
  } catch (error) {
    console.error("Error deleting address:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

const bucket = admin.storage().bucket();
const upload = multer({ storage: multer.memoryStorage() });

router.post("/save-payment-details", upload.single("qrCode"), async (req, res) => {
  const db = admin.firestore();
  try {
    const { userId, upiId, phoneNumber } = req.body;
    const file = req.file;

    if (!userId) {
      return res.status(400).json({ error: "userId is required" });
    }

    let qrCodeUrl = null;

    // Handle QR upload
    if (file) {
      const blob = bucket.file(`upi_qr_codes/${Date.now()}_${file.originalname}`);
      const blobStream = blob.createWriteStream({ resumable: false });

      blobStream.end(file.buffer);

      await new Promise((resolve, reject) => {
        blobStream.on("finish", resolve);
        blobStream.on("error", reject);
      });

      // Make file public (optional)
      await blob.makePublic();
      qrCodeUrl = blob.publicUrl();
    }

    // Save to Firestore
    const docRef = db.collection("paymentDetails").doc(userId);
    await docRef.set(
      {
        qrCodeUrl: qrCodeUrl || null,
        upiId: upiId || null,
        phoneNumber: phoneNumber || null,
        updatedAt: new Date(),
      },
      { merge: true }
    );

    res.status(200).json({ message: "Payment details saved successfully" });
  } catch (err) {
    console.error("Error saving payment details:", err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

module.exports = router;
