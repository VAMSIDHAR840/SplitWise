const mongoose = require("mongoose");

const connectDB = async () => {
  try {
    const mongoUri = process.env.MONGO_URI?.trim();
    if (!/^mongodb(?:\+srv)?:\/\//i.test(mongoUri || "")) {
      throw new Error("MONGO_URI must start with mongodb:// or mongodb+srv://");
    }

    await mongoose.connect(mongoUri);
    console.log("MongoDB connected");
  } catch (err) {
    console.error("MongoDB connection error:", err.message);
    process.exit(1);
  }
};

module.exports = connectDB;
  