const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const express = require("express");
const cors = require("cors");
const { default: Stripe } = require("stripe");
require("dotenv").config();

const app = express();
const port = process.env.PORT || 3000;
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
app.use(cors());
app.use(express.json());

const uri = process.env.MONGODB_URI;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true, // Later it's replace to false
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // Database and Collections
    const db = client.db("scholarX");
    const usersCollection = db.collection("users");
    const scholarshipsCollection = db.collection("scholarships");
    const appliedCollection = db.collection("appliedScholarships");
    const reviewsCollection = db.collection("reviews");

    // ✅ GET /users - Get all users
    app.get("/users", async (req, res) => {
      const email = req.query.email;
      if (email) {
        const user = await usersCollection.findOne({ email });
        if (user) {
          return res.send(user);
        } else {
          return res.status(404).send({ message: "User not found" });
        }
      }

      const allUsers = await usersCollection.find().toArray();
      res.send(allUsers);
    });

    // ✅ POST /users - Register user (email/password or Google)
    app.post("/users", async (req, res) => {
      try {
        const user = req.body;
        user.created_at = Date.now();
        user.last_loggedIn = Date.now();

        if (!user?.email) {
          return res.status(400).json({ message: "Email is required" });
        }

        const query = { email: user.email };

        // Check if user already exists
        const existingUser = await usersCollection.findOne(query);

        // Update User Data
        if (existingUser) {
          const result = await usersCollection.updateOne(query, {
            $set: { last_loggedIn: Date.now() },
          });
          return res
            .status(200)
            .json({ message: "User already exists", user: result });
        }

        // Insert new user
        const result = await usersCollection.insertOne(user);
        return res.status(201).json({
          message: "User registered successfully",
          userId: result.insertedId,
        });
      } catch (error) {
        console.error("Error in /users POST:", error);
        return res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // PATCH /users/:id update users role
    app.patch("/users/:id", async (req, res) => {
      const id = req.params.id;
      const { role } = req.body;

      const result = await usersCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { role } }
      );

      res.send({ message: "Role updated", result });
    });

    // Delete user
    app.delete("/users/:id", async (req, res) => {
      try {
        const id = req.params.id;

        const result = await usersCollection.deleteOne({
          _id: new ObjectId(id),
        });

        if (result.deletedCount === 0) {
          return res.status(404).json({ message: "User not found" });
        }

        res.status(200).json({ message: "User deleted successfully" });
      } catch (error) {
        console.error("Error deleting user:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // Get all scholarships (no pagination)
    app.get("/all-scholarships", async (req, res) => {
      try {
        const scholarships = await scholarshipsCollection.find({}).toArray();
        res.status(200).json({ scholarships });
      } catch (error) {
        console.error("Error fetching all scholarships:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // ✅ GET /scholarships?page=1&limit=6&search=engineering
    app.get("/scholarships", async (req, res) => {
      try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 6;
        const skip = (page - 1) * limit;
        const search = req.query.search || "";

        const searchQuery = {
          $or: [
            { scholarshipName: { $regex: search, $options: "i" } },
            { universityName: { $regex: search, $options: "i" } },
            { degree: { $regex: search, $options: "i" } },
          ],
        };

        const totalCount = await scholarshipsCollection.countDocuments(
          searchQuery
        );
        const scholarships = await scholarshipsCollection
          .find(searchQuery)
          .skip(skip)
          .limit(limit)
          .toArray();

        res.status(200).json({ totalCount, scholarships });
      } catch (error) {
        console.error("Error fetching scholarships:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // ✅ GET /scholarships/:id - Get single scholarship by ID
    app.get("/scholarship/:id", async (req, res) => {
      try {
        const id = req.params.id;
        const scholarship = await scholarshipsCollection.findOne({
          _id: new ObjectId(id),
        });

        if (!scholarship) {
          return res.status(404).json({ message: "Scholarship not found" });
        }

        res.status(200).json(scholarship);
      } catch (error) {
        console.error("Error getting scholarship by ID:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // ✅ GET /scholarships/top - Top 6 low-fee, recent scholarships
    app.get("/scholarships/top", async (req, res) => {
      try {
        const topScholarships = await scholarshipsCollection
          .find()
          .sort({ applicationFee: 1, createdAt: -1 }) // Low fee first, recent first
          .limit(6)
          .toArray();

        res.status(200).json(topScholarships);
      } catch (error) {
        console.error("Error fetching top scholarships:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // ✅ POST /scholarships - Add a new scholarship
    app.post("/scholarships", async (req, res) => {
      try {
        const scholarship = req.body;

        scholarship.createdAt = new Date(); // Auto add creation time

        const result = await scholarshipsCollection.insertOne(scholarship);
        res.status(201).json({
          message: "Scholarship added successfully",
          id: result.insertedId,
        });
      } catch (error) {
        console.error("Error adding scholarship:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // ===== Manage Scholarship

    // Update Scholarship Data
    app.put("/scholarships/:id", async (req, res) => {
      try {
        const id = req.params.id;
        const { _id, ...updateData } = req.body; // 👈 Remove _id before update

        const result = await scholarshipsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: updateData }
        );

        if (result.matchedCount === 0) {
          return res.status(404).json({ message: "Scholarship not found" });
        }

        res.status(200).json({ message: "Scholarship updated successfully" });
      } catch (error) {
        console.error("Error updating:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    });

    // Delete Scholarship
    app.delete("/scholarships/:id", async (req, res) => {
      try {
        const result = await scholarshipsCollection.deleteOne({
          _id: new ObjectId(req.params.id),
        });
        if (result.deletedCount === 0) {
          return res.status(404).json({ message: "Scholarship not found" });
        }
        res.status(200).json({ message: "Deleted successfully" });
      } catch (error) {
        console.error("Error deleting:", error);
        res.status(500).json({ message: "Server error" });
      }
    });

    // ==== POST: CREATE PAYMENT INTENT
    app.post("/create-payment-intent", async (req, res) => {
      try {
        const { amount, applicationData } = req.body;

        const session = await stripe.checkout.sessions.create({
          payment_method_types: ["card"],
          line_items: [
            {
              price_data: {
                currency: "usd",
                unit_amount: parseInt(amount * 100), // amount in cents
                product_data: {
                  name: "Scholarship Application Fee",
                  description: `Scholarship: ${applicationData.scholarshipName}`,
                },
              },
              quantity: 1,
            },
          ],
          mode: "payment",
          success_url: `${
            process.env.CLIENT_URL
          }/payment-success?data=${encodeURIComponent(
            JSON.stringify(applicationData)
          )}`,
          cancel_url: `${process.env.CLIENT_URL}`,
        });

        res.send({ url: session.url });
      } catch (error) {
        console.error("Stripe error:", error);
        res.status(500).send({ error: "Failed to create payment session" });
      }
    });

    // Get all applications by user email
    app.get("/applied-scholarships", async (req, res) => {
      const email = req.query.email;
      if (!email) return res.status(400).send({ error: "Email is required" });

      const applications = await appliedCollection.find({ userEmail: email })
        .toArray();
      res.send(applications);
    });

    // ✅ Save application data after successful payment
    app.post("/applied-scholarships", async (req, res) => {
      try {
        const application = req.body;
        application.appliedAt = new Date();
        
        const existing = await appliedCollection.findOne({
          userId: application.userId,
          scholarship_id: application.scholarship_id
        });

        if (existing) {
          return res.status(409).send({ error: "Application already exists" });
        }

        const result = await appliedCollection.insertOne(application);
        if (result.insertedId) {
          res.send({ success: true, id: result.insertedId });
        } else {
          res.status(500).send({ error: "Failed to save application" });
        }
      } catch (err) {
        console.error("MongoDB error:", err);
        res.status(500).send({ error: "Database error" });
      }
    });

    // PATCH to update/edit application
    app.patch("/update-application/:id", async (req, res) => {
      const id = req.params.id;
      const updatedData = { ...req.body };
      delete updatedData._id; // 🔥 Prevent trying to overwrite _id
      const result = await db
        .collection("appliedScholarships")
        .updateOne({ _id: new ObjectId(id) }, { $set: updatedData });
      res.send(result);
    });

    // 🔄 Get all applied scholarships (admin/moderator) with optional sorting
    app.get("/all-applied-scholarships", async (req, res) => {
      try {
        const sortBy = req.query.sortBy;

        let sortOptions = {};
        if (sortBy === "appliedAt") {
          sortOptions = { appliedAt: -1 }; // Newest applied first
        } else if (sortBy === "applicationDeadline") {
          sortOptions = { applicationDeadline: 1 }; // Soonest deadline first
        }

        const apps = await appliedCollection.find().sort(sortOptions).toArray();
        res.send(apps);
      } catch (error) {
        console.error("Error fetching applications:", error);
        res.status(500).send({ error: "Failed to fetch applications" });
      }
    });

    // ❌ Cancel application For Admin/Moderator
    app.patch("/cancel-application/:id", async (req, res) => {
      const id = req.params.id;
      const result = await appliedCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { status: "rejected" } }
      );
      res.send(result);
    });

    // ❌ Delete application by ID for User
    app.delete("/cancel-application/:id", async (req, res) => {
      const id = req.params.id;
      const result = await appliedCollection.deleteOne({
        _id: new ObjectId(id),
      });
      res.send(result);
    });

    // ✏️ Add feedback to an application
    app.patch("/application-feedback/:id", async (req, res) => {
      const id = req.params.id;
      const { feedback } = req.body;

      const result = await appliedCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { feedback } }
      );
      res.send(result);
    });

    // GET /check-application?email=user@example.com&scholarshipId=scholarship_id

    app.get("/check-application", async (req, res) => {
      const { email, scholarshipId } = req.query;
      if (!email || !scholarshipId) {
        return res
          .status(400)
          .json({ message: "Missing email or scholarshipId" });
      }

      const existingApp = await appliedCollection.findOne({
        userEmail: email,
        scholarship_id: scholarshipId,
      });

      res.json({ applied: !!existingApp });
    });

    // ✅ Get all reviews for a scholarship by university ID
    app.get("/reviews-by-scholarship/:id", async (req, res) => {
      try {
        const { id } = req.params;
        const reviews = await reviewsCollection
          .find({ universityId: id })
          .toArray();
        res.json(reviews);
      } catch (error) {
        console.error("Error fetching reviews:", error);
        res.status(500).json({ error: "Internal Server Error" });
      }
    });

    // ✅ Get all reviews for a scholarship
    app.get("/my-reviews", async (req, res) => {
      const email = req.query.email;
      try {
        const result = await reviewsCollection
          .find({ userEmail: email })
          .toArray();
        res.send(result);
      } catch (error) {
        res.status(500).send({ message: "Failed to fetch reviews" });
      }
    });

    // ✅ Get all reviews for all scholarships
    app.get("/all-reviews", async (req, res) => {
      try {
        const result = await reviewsCollection.find().toArray();
        res.send(result);
      } catch (error) {
        res.status(500).send({ message: "Failed to fetch reviews" });
      }
    });

    // ✏️ Post a review for a scholarship
    app.post("/add-review", async (req, res) => {
      const review = req.body;
      try {
        const result = await reviewsCollection.insertOne(review);
        res.send(result);
      } catch (error) {
        res.status(500).send({ message: "Failed to add review" });
      }
    });

    // Delete review by ID
    app.delete("/delete-review/:id", async (req, res) => {
      const id = req.params.id;
      try {
        const result = await reviewsCollection.deleteOne({
          _id: new ObjectId(id),
        });
        res.send(result);
      } catch (error) {
        res.status(500).send({ message: "Failed to delete review" });
      }
    });

    // Update review by ID
    app.patch("/update-review/:id", async (req, res) => {
      const id = req.params.id;
      const updatedReview = req.body;
      try {
        const result = await reviewsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: updatedReview }
        );
        res.send(result);
      } catch (error) {
        res.status(500).send({ message: "Failed to update review" });
      }
    });

    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("Welcome ScholarX Server");
});

app.listen(port, () => {
  console.log(`Server is running On port ${port}`);
});
