import Review from "../models/Review.js"; //  updated model
import Service from "../models/service.js";
import Notification from "../models/Notification.js";
import Booking from "../models/Booking.js";
import mongoose from "mongoose";

export const addReview = async (req, res) => {
  try {
    const { bookingId, serviceId, rating, review, comment } = req.body;

    if (!bookingId || !mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "A valid booking ID is required",
      });
    }

    const numericRating = Number(rating);
    if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({
        success: false,
        message: "Rating must be between 1 and 5",
      });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    const customerId =
      (booking.customer || booking.user)?.toString();
    if (customerId !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "Only the booking customer can submit a review",
      });
    }

    if (booking.status !== "completed") {
      return res.status(409).json({
        success: false,
        message: "Reviews require a completed booking",
      });
    }

    const resolvedServiceId =
      serviceId || booking.service?.toString();

    if (
      resolvedServiceId &&
      resolvedServiceId.toString() !== booking.service?.toString()
    ) {
      return res.status(400).json({
        success: false,
        message: "Service does not belong to this booking",
      });
    }

    if (!resolvedServiceId) {
      return res.status(400).json({
        success: false,
        message: "Service ID is required",
      });
    }

    ///  PREVENT DUPLICATE REVIEW (NEW)
    if (bookingId) {
      const exists = await Review.findOne({ bookingId });

      if (exists) {
        return res.status(400).json({
          message: "Already reviewed",
        });
      }
    }

    ///  CREATE REVIEW (MERGED STRUCTURE)
    const newReview = await Review.create({
      //  OLD STRUCTURE (PRESERVED)
      service: resolvedServiceId,
      user: req.user._id,
      rating: numericRating,
      comment: comment || review || "",

      //  NEW STRUCTURE
      bookingId,
      serviceId: resolvedServiceId,
      userId: req.user._id,
      review: review || comment || "",
    });

    ///  UPDATE SERVICE RATING (PRESERVED )
    const reviews = await Review.find({ service: serviceId });

    const avgRating =
      reviews.reduce((acc, r) => acc + (r.rating || 0), 0) /
      (reviews.length || 1);

    await Service.findByIdAndUpdate(serviceId, {
      rating: avgRating,
      reviewCount: reviews.length,
    });

    booking.rating = numericRating;
    booking.review = review || comment || "";
    booking.reviewedAt = new Date();
    await booking.save();

    res.status(201).json({
      success: true,
      message: "Review added",
      review: newReview,
    });

  } catch (err) {
    console.error("❌ Add Review Error:", err);

    res.status(500).json({
      message: "Failed to add review",
      error: err.message,
    });
  }
};