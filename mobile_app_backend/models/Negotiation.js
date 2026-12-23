import mongoose from "mongoose";

const negotiationSchema = new mongoose.Schema(
  {
    roomId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
      index: true,
    },
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ["open", "accepted", "rejected", "cancelled", "locked"],
      default: "open",
      index: true,
    },
    currentRound: {
      type: Number,
      default: 0,
      min: 0,
    },
    finalAmount: {
      type: Number,
      default: null,
      min: 0,
    },
    finalCurrency: {
      type: String,
      trim: true,
      uppercase: true,
      default: "INR",
    },
    acceptedOffer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    acceptedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    lockedAt: {
      type: Date,
      default: null,
    },
    proposedBookingDate: {
      type: Date,
      default: null,
    },
    proposedBookingTime: {
      type: String,
      trim: true,
      default: "",
    },
    proposedDuration: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true }
);

export default mongoose.models.Negotiation ||
  mongoose.model("Negotiation", negotiationSchema);
