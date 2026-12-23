import mongoose from "mongoose";

const { Schema } = mongoose;

// =====================================================
// CONSTANTS
// =====================================================

export const BOOKING_STATUSES = Object.freeze({
  PENDING: "pending",
  ACCEPTED: "accepted",
  OTP_VERIFIED: "otp_verified",
  REJECTED: "rejected",
  IN_PROGRESS: "in_progress",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
});

export const PAYMENT_STATUSES = Object.freeze({
  PENDING: "pending",
  PAID: "paid",
  FAILED: "failed",
  REFUNDED: "refunded",
});

export const PAYMENT_METHODS = Object.freeze({
  COD: "COD",
  ONLINE: "ONLINE",
});

const TERMINAL_BOOKING_STATUSES = Object.freeze([
  BOOKING_STATUSES.COMPLETED,
  BOOKING_STATUSES.REJECTED,
  BOOKING_STATUSES.CANCELLED,
]);

const WRITABLE_CHAT_STATUSES = Object.freeze([
  BOOKING_STATUSES.PENDING,
  BOOKING_STATUSES.ACCEPTED,
  BOOKING_STATUSES.OTP_VERIFIED,
  BOOKING_STATUSES.IN_PROGRESS,
]);

const READ_ONLY_CHAT_STATUSES = Object.freeze([
  BOOKING_STATUSES.COMPLETED,
  BOOKING_STATUSES.REJECTED,
  BOOKING_STATUSES.CANCELLED,
]);

const CALL_ENABLED_STATUSES = Object.freeze([
  BOOKING_STATUSES.ACCEPTED,
  BOOKING_STATUSES.OTP_VERIFIED,
  BOOKING_STATUSES.IN_PROGRESS,
]);

// =====================================================
// STATUS HISTORY SCHEMA
// =====================================================

const statusHistorySchema = new Schema(
  {
    status: {
      type: String,
      enum: Object.values(BOOKING_STATUSES),
      required: [
        true,
        "Booking history status is required",
      ],
    },

    changedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    note: {
      type: String,
      trim: true,
      default: "",
      maxlength: [
        1000,
        "Status history note cannot exceed 1000 characters",
      ],
    },

    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    _id: false,
  }
);

// =====================================================
// GEOLOCATION SCHEMA
// =====================================================

const locationPointSchema = new Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      default: "Point",
    },

    coordinates: {
      type: [Number],
      default: [0, 0],

      validate: {
        validator(value) {
          if (
            !Array.isArray(value) ||
            value.length !== 2
          ) {
            return false;
          }

          const longitude = Number(value[0]);
          const latitude = Number(value[1]);

          return (
            Number.isFinite(longitude) &&
            Number.isFinite(latitude) &&
            longitude >= -180 &&
            longitude <= 180 &&
            latitude >= -90 &&
            latitude <= 90
          );
        },

        message:
          "Location coordinates must use [longitude, latitude]",
      },
    },
  },
  {
    _id: false,
  }
);

// =====================================================
// BOOKING SCHEMA
// =====================================================

const bookingSchema = new Schema(
  {
    // =================================================
    // CUSTOMER
    // =================================================

    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [
        true,
        "Customer is required",
      ],
      index: true,
    },

    customer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    // =================================================
    // SERVICE / PROVIDER
    // =================================================

    service: {
      type: Schema.Types.ObjectId,
      ref: "Service",
      required: [
        true,
        "Service is required",
      ],
      index: true,
    },

    provider: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [
        true,
        "Service provider is required",
      ],
      index: true,
    },

    // =================================================
    // IDENTIFICATION
    // =================================================

    bookingNumber: {
      type: String,
      trim: true,
      uppercase: true,
      unique: true,
      sparse: true,
      index: true,
    },

    // =================================================
    // SCHEDULE
    // =================================================

    bookingDate: {
      type: Date,
      required: [
        true,
        "Booking date is required",
      ],
      index: true,
    },

    date: {
      type: Date,
      default: null,
    },

    bookingTime: {
      type: String,
      trim: true,
      default: "",
    },

    endDate: {
      type: Date,
      default: null,
    },

    duration: {
      type: String,
      trim: true,
      default: "",
    },

    durationMinutes: {
      type: Number,
      default: 0,
      min: [
        0,
        "Duration cannot be negative",
      ],
    },

    hoursBooked: {
      type: Number,
      default: 1,
      min: [
        1,
        "Hours booked must be at least one",
      ],
    },

    // =================================================
    // CONTACT
    // =================================================

    contactNumber: {
      type: String,
      trim: true,
      default: "",
    },

    alternateContactNumber: {
      type: String,
      trim: true,
      default: "",
    },

    guestCount: {
      type: Number,
      default: 0,
      min: [
        0,
        "Guest count cannot be negative",
      ],
    },

    // =================================================
    // ADDRESS
    // =================================================

    locationType: {
      type: String,
      trim: true,
      default: "",
    },

    serviceLocationType: {
      type: String,
      trim: true,
      default: "",
    },

    landmark: {
      type: String,
      trim: true,
      default: "",
    },

    nearbyLocation: {
      type: String,
      trim: true,
      default: "",
    },

    address: {
      type: String,
      required: [
        true,
        "Service address is required",
      ],
      trim: true,
      maxlength: [
        500,
        "Address cannot exceed 500 characters",
      ],
    },

    location: {
      type: String,
      trim: true,
      default: "",
    },

    locationPoint: {
      type: locationPointSchema,

      default: () => ({
        type: "Point",
        coordinates: [0, 0],
      }),
    },

    // =================================================
    // NOTES
    // =================================================

    notes: {
      type: String,
      trim: true,
      default: "",
      maxlength: [
        2000,
        "Notes cannot exceed 2000 characters",
      ],
    },

    specialInstructions: {
      type: String,
      trim: true,
      default: "",
      maxlength: [
        2000,
        "Special instructions cannot exceed 2000 characters",
      ],
    },

    // =================================================
    // PRICING
    // =================================================

    pricePerHour: {
      type: Number,
      default: 0,
      min: [
        0,
        "Price per hour cannot be negative",
      ],
    },

    basePrice: {
      type: Number,
      default: 0,
      min: [
        0,
        "Base price cannot be negative",
      ],
    },

    subtotal: {
      type: Number,
      default: 0,
      min: [
        0,
        "Subtotal cannot be negative",
      ],
    },

    platformFee: {
      type: Number,
      default: 0,
      min: [
        0,
        "Platform fee cannot be negative",
      ],
    },

    taxAmount: {
      type: Number,
      default: 0,
      min: [
        0,
        "Tax amount cannot be negative",
      ],
    },

    discountAmount: {
      type: Number,
      default: 0,
      min: [
        0,
        "Discount amount cannot be negative",
      ],
    },

    totalPrice: {
      type: Number,
      required: [
        true,
        "Total booking price is required",
      ],
      default: 0,
      min: [
        0,
        "Total price cannot be negative",
      ],
    },

    totalAmount: {
      type: Number,
      default: 0,
      min: [
        0,
        "Total amount cannot be negative",
      ],
    },
    negotiatedAmount: {
      type: Number,
      default: null,
      min: 0,
    },
    negotiatedCurrency: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },
    negotiatedAt: {
      type: Date,
      default: null,
    },
    negotiationLocked: {
      type: Boolean,
      default: false,
      index: true,
    },
    negotiationRoomId: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: "INR",
    },

    couponCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },

    // =================================================
    // PAYMENT
    // =================================================

    paymentMethod: {
      type: String,
      enum: Object.values(PAYMENT_METHODS),
      default: PAYMENT_METHODS.COD,
      uppercase: true,
    },

    paymentStatus: {
      type: String,
      enum: Object.values(PAYMENT_STATUSES),
      default: PAYMENT_STATUSES.PENDING,
      lowercase: true,
    },

    paymentId: {
      type: String,
      trim: true,
      default: "",
    },

    transactionId: {
      type: String,
      trim: true,
      default: "",
    },

    paidAt: {
      type: Date,
      default: null,
    },

    // =================================================
    // BOOKING STATUS
    // =================================================

    status: {
      type: String,
      enum: Object.values(BOOKING_STATUSES),
      default: BOOKING_STATUSES.PENDING,
      lowercase: true,
      index: true,
    },

    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },

    rejectionReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: [
        1000,
        "Rejection reason cannot exceed 1000 characters",
      ],
    },

    cancellationReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: [
        1000,
        "Cancellation reason cannot exceed 1000 characters",
      ],
    },

    // =================================================
    // PROVIDER ARRIVAL
    // =================================================

    providerArrived: {
      type: Boolean,
      default: false,
      index: true,
    },

    providerArrivedAt: {
      type: Date,
      default: null,
    },

    providerArrivalLocation: {
      type: locationPointSchema,

      default: () => ({
        type: "Point",
        coordinates: [0, 0],
      }),
    },

    providerArrivalDistanceMeters: {
      type: Number,
      default: null,
      min: [
        0,
        "Provider arrival distance cannot be negative",
      ],
    },

    providerArrivalVerified: {
      type: Boolean,
      default: false,
    },

    // =================================================
    // OTP
    // =================================================

    serviceOtpHash: {
      type: String,
      trim: true,
      default: "",
      select: false,
    },

    serviceOtpDisplay: {
      type: String,
      trim: true,
      default: "",
      select: false,
    },

    serviceOtpExpiresAt: {
      type: Date,
      default: null,
      select: false,
    },

    otpVerified: {
      type: Boolean,
      default: false,
      index: true,
    },

    otpVerifiedAt: {
      type: Date,
      default: null,
    },

    otpVerifiedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    otpAttempts: {
      type: Number,
      default: 0,
      min: [
        0,
        "OTP attempts cannot be negative",
      ],
    },

    otpLockedUntil: {
      type: Date,
      default: null,
    },

    // =================================================
    // STATUS TIMESTAMPS
    // =================================================

    acceptedAt: {
      type: Date,
      default: null,
    },

    rejectedAt: {
      type: Date,
      default: null,
    },

    startedAt: {
      type: Date,
      default: null,
    },

    completedAt: {
      type: Date,
      default: null,
    },

    cancelledAt: {
      type: Date,
      default: null,
    },

    // =================================================
    // INVOICE
    // =================================================

    invoiceNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },

    invoiceGeneratedAt: {
      type: Date,
      default: null,
    },

    invoiceUrl: {
      type: String,
      trim: true,
      default: "",
    },

    // =================================================
    // RATING
    // =================================================

    rating: {
      type: Number,
      min: [
        1,
        "Rating must be at least one",
      ],
      max: [
        5,
        "Rating cannot exceed five",
      ],
      default: null,
    },

    review: {
      type: String,
      trim: true,
      default: "",
      maxlength: [
        2000,
        "Review cannot exceed 2000 characters",
      ],
    },

    reviewedAt: {
      type: Date,
      default: null,
    },

    // =================================================
    // BOOKING CHAT
    // =================================================

    chatRoomId: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },

    chatEnabled: {
      type: Boolean,
      default: true,
      index: true,
    },

    chatClosedAt: {
      type: Date,
      default: null,
    },

    // =================================================
    // SOFT DELETE
    // =================================================

    isCustomerDeleted: {
      type: Boolean,
      default: false,
    },

    isProviderDeleted: {
      type: Boolean,
      default: false,
    },

    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,

    optimisticConcurrency: true,

    toJSON: {
      virtuals: true,
    },

    toObject: {
      virtuals: true,
    },
  }
);

// =====================================================
// VIRTUAL FIELDS
// =====================================================

bookingSchema
  .virtual("customerId")
  .get(function getCustomerId() {
    return (
      this.customer?._id?.toString() ||
      this.customer?.toString() ||
      this.user?._id?.toString() ||
      this.user?.toString() ||
      ""
    );
  });

bookingSchema
  .virtual("providerId")
  .get(function getProviderId() {
    return (
      this.provider?._id?.toString() ||
      this.provider?.toString() ||
      ""
    );
  });

bookingSchema
  .virtual("serviceId")
  .get(function getServiceId() {
    return (
      this.service?._id?.toString() ||
      this.service?.toString() ||
      ""
    );
  });

bookingSchema
  .virtual("amount")
  .get(function getAmount() {
    return (
      Number(
        this.totalAmount || 0
      ) ||
      Number(
        this.totalPrice || 0
      )
    );
  });

bookingSchema
  .virtual("bookingStatus")
  .get(function getBookingStatus() {
    return (
      this.status ||
      BOOKING_STATUSES.PENDING
    );
  });

bookingSchema
  .virtual("isTerminal")
  .get(function getIsTerminal() {
    return TERMINAL_BOOKING_STATUSES.includes(
      this.status
    );
  });

// =====================================================
// CALL / CONTACT RULES
// =====================================================

bookingSchema
  .virtual("canCall")
  .get(function canCall() {
    return CALL_ENABLED_STATUSES.includes(
      this.status
    );
  });

bookingSchema
  .virtual("phoneVisible")
  .get(function phoneVisible() {
    return CALL_ENABLED_STATUSES.includes(
      this.status
    );
  });

bookingSchema
  .virtual("contactEnabled")
  .get(function contactEnabled() {
    return CALL_ENABLED_STATUSES.includes(
      this.status
    );
  });

// =====================================================
// CUSTOMER / PROVIDER ACTION RULES
// =====================================================

bookingSchema
  .virtual("canCustomerCancel")
  .get(function canCustomerCancel() {
    return [
      BOOKING_STATUSES.PENDING,
      BOOKING_STATUSES.ACCEPTED,
    ].includes(this.status);
  });

bookingSchema
  .virtual("canProviderAccept")
  .get(function canProviderAccept() {
    return (
      this.status ===
      BOOKING_STATUSES.PENDING
    );
  });

bookingSchema
  .virtual("canProviderReject")
  .get(function canProviderReject() {
    return (
      this.status ===
      BOOKING_STATUSES.PENDING
    );
  });

bookingSchema
  .virtual("canProviderMarkArrived")
  .get(
    function canProviderMarkArrived() {
      return (
        this.status ===
          BOOKING_STATUSES.ACCEPTED &&
        this.providerArrived !== true
      );
    }
  );

bookingSchema
  .virtual("canVerifyOtp")
  .get(function canVerifyOtp() {
    return (
      this.status ===
        BOOKING_STATUSES.ACCEPTED &&
      this.providerArrived === true &&
      this.otpVerified !== true
    );
  });

bookingSchema
  .virtual("canStart")
  .get(function canStart() {
    return (
      this.status ===
        BOOKING_STATUSES.OTP_VERIFIED &&
      this.providerArrived === true &&
      this.otpVerified === true
    );
  });

bookingSchema
  .virtual("canComplete")
  .get(function canComplete() {
    return (
      this.status ===
      BOOKING_STATUSES.IN_PROGRESS
    );
  });

// =====================================================
// CHAT VIRTUALS
// =====================================================

bookingSchema
  .virtual("canChat")
  .get(function canChat() {
    const roomId =
      this.chatRoomId
        ?.toString()
        .trim() || "";

    return (
      this.chatEnabled === true &&
      roomId.length > 0 &&
      WRITABLE_CHAT_STATUSES.includes(
        this.status
      )
    );
  });

bookingSchema
  .virtual("isChatReadOnly")
  .get(function isChatReadOnly() {
    const roomId =
      this.chatRoomId
        ?.toString()
        .trim() || "";

    return (
      roomId.length > 0 &&
      READ_ONLY_CHAT_STATUSES.includes(
        this.status
      )
    );
  });

bookingSchema
  .virtual("isChatAvailable")
  .get(function isChatAvailable() {
    const roomId =
      this.chatRoomId
        ?.toString()
        .trim() || "";

    return roomId.length > 0;
  });

bookingSchema
  .virtual("canViewChatHistory")
  .get(function canViewChatHistory() {
    const roomId =
      this.chatRoomId
        ?.toString()
        .trim() || "";

    return (
      roomId.length > 0 &&
      READ_ONLY_CHAT_STATUSES.includes(
        this.status
      )
    );
  });

// =====================================================
// OTP AVAILABILITY
// =====================================================

bookingSchema
  .virtual("isOtpAvailable")
  .get(function getIsOtpAvailable() {
    return (
      this.status ===
        BOOKING_STATUSES.ACCEPTED &&
      this.providerArrived === true &&
      this.otpVerified !== true
    );
  });

// =====================================================
// SERVICE DURATION
// =====================================================

bookingSchema
  .virtual("serviceDurationMinutes")
  .get(
    function getServiceDurationMinutes() {
      if (
        !this.startedAt ||
        !this.completedAt
      ) {
        return Number(
          this.durationMinutes || 0
        );
      }

      const startedTime =
        new Date(
          this.startedAt
        ).getTime();

      const completedTime =
        new Date(
          this.completedAt
        ).getTime();

      if (
        Number.isNaN(
          startedTime
        ) ||
        Number.isNaN(
          completedTime
        )
      ) {
        return 0;
      }

      return Math.max(
        0,
        Math.round(
          (
            completedTime -
            startedTime
          ) /
            60000
        )
      );
    }
  );

// =====================================================
// DOCUMENT METHODS
// =====================================================

bookingSchema.methods.addStatusHistory =
  function addStatusHistory({
    status,
    changedBy = null,
    note = "",
    changedAt = new Date(),
  }) {
    if (
      !Array.isArray(
        this.statusHistory
      )
    ) {
      this.statusHistory = [];
    }

    const normalizedStatus =
      status
        ?.toString()
        .trim()
        .toLowerCase()
        .replaceAll("-", "_")
        .replaceAll(" ", "_");

    if (
      !Object.values(
        BOOKING_STATUSES
      ).includes(
        normalizedStatus
      )
    ) {
      throw new Error(
        `Invalid booking status: ${normalizedStatus}`
      );
    }

    this.statusHistory.push({
      status:
        normalizedStatus,

      changedBy:
        changedBy || null,

      note:
        note?.toString().trim() ||
        "",

      changedAt,
    });

    return this;
  };

bookingSchema.methods.isOwnedByCustomer =
  function isOwnedByCustomer(
    customerId
  ) {
    if (!customerId) {
      return false;
    }

    const normalizedCustomerId =
      customerId.toString();

    return (
      this.customer?.toString() ===
        normalizedCustomerId ||
      this.user?.toString() ===
        normalizedCustomerId
    );
  };

bookingSchema.methods.isAssignedToProvider =
  function isAssignedToProvider(
    providerId
  ) {
    if (!providerId) {
      return false;
    }

    return (
      this.provider?.toString() ===
      providerId.toString()
    );
  };

bookingSchema.methods.isOtpLocked =
  function isOtpLocked() {
    if (!this.otpLockedUntil) {
      return false;
    }

    return (
      new Date(
        this.otpLockedUntil
      ).getTime() > Date.now()
    );
  };

bookingSchema.methods.markProviderArrived =
  function markProviderArrived({
    latitude,
    longitude,
    distanceMeters = null,
    locationVerified = false,
    changedBy = null,
  }) {
    if (
      this.status !==
      BOOKING_STATUSES.ACCEPTED
    ) {
      throw new Error(
        "Provider arrival can only be marked after booking acceptance"
      );
    }

    const normalizedLatitude =
      Number(latitude);

    const normalizedLongitude =
      Number(longitude);

    if (
      !Number.isFinite(
        normalizedLatitude
      ) ||
      normalizedLatitude < -90 ||
      normalizedLatitude > 90 ||
      !Number.isFinite(
        normalizedLongitude
      ) ||
      normalizedLongitude < -180 ||
      normalizedLongitude > 180
    ) {
      throw new Error(
        "Valid Provider arrival coordinates are required"
      );
    }

    const now =
      new Date();

    this.providerArrived =
      true;

    this.providerArrivedAt =
      now;

    this.providerArrivalLocation = {
      type: "Point",

      coordinates: [
        normalizedLongitude,
        normalizedLatitude,
      ],
    };

    this.providerArrivalDistanceMeters =
      distanceMeters === null
        ? null
        : Math.max(
            0,
            Number(
              distanceMeters || 0
            )
          );

    this.providerArrivalVerified =
      locationVerified === true;

    /*
     * Provider arrival does not close or change
     * the booking Chat room.
     */
    this.chatEnabled = true;
    this.chatClosedAt = null;

    this.addStatusHistory({
      status:
        this.status,

      changedBy,

      note:
        "Provider arrived at the service location",

      changedAt:
        now,
    });

    return this;
  };

// =====================================================
// CHAT LIFECYCLE SYNCHRONIZATION
// =====================================================

function synchronizeChatLifecycle(
  booking,
  now = new Date()
) {
  const roomId =
    booking.chatRoomId
      ?.toString()
      .trim() || "";

  /*
   * There is no usable Booking Chat without a room.
   */
  if (!roomId) {
    booking.chatEnabled = false;

    return booking;
  }

  /*
   * Booking Chat is writable while the booking
   * is active.
   *
   * OTP verification is deliberately NOT required
   * for Chat under the final business rule.
   */
  if (
    WRITABLE_CHAT_STATUSES.includes(
      booking.status
    )
  ) {
    booking.chatEnabled = true;
    booking.chatClosedAt = null;

    return booking;
  }

  /*
   * Terminal bookings preserve the room and message
   * history, but no new messages may be sent.
   */
  if (
    READ_ONLY_CHAT_STATUSES.includes(
      booking.status
    )
  ) {
    booking.chatEnabled = false;

    booking.chatClosedAt =
      booking.chatClosedAt ||
      now;

    return booking;
  }

  booking.chatEnabled = false;

  return booking;
}

// =====================================================
// NORMALIZATION BEFORE VALIDATION
// =====================================================

bookingSchema.pre(
  "validate",
  function normalizeBooking(next) {
    try {
      if (
        !this.customer &&
        this.user
      ) {
        this.customer =
          this.user;
      }

      if (
        !this.user &&
        this.customer
      ) {
        this.user =
          this.customer;
      }

      if (
        !this.bookingDate &&
        this.date
      ) {
        this.bookingDate =
          this.date;
      }

      if (
        !this.date &&
        this.bookingDate
      ) {
        this.date =
          this.bookingDate;
      }

      const stringFields = [
        "bookingTime",
        "duration",
        "address",
        "location",
        "contactNumber",
        "alternateContactNumber",
        "locationType",
        "serviceLocationType",
        "landmark",
        "nearbyLocation",
        "notes",
        "specialInstructions",
        "couponCode",
        "rejectionReason",
        "cancellationReason",
        "invoiceNumber",
        "invoiceUrl",
        "paymentId",
        "transactionId",
        "chatRoomId",
      ];

      for (
        const field of
        stringFields
      ) {
        this[field] =
          typeof this[field] ===
          "string"
            ? this[field].trim()
            : "";
      }

      this.hoursBooked =
        Math.max(
          1,
          Number(
            this.hoursBooked || 1
          )
        );

      this.guestCount =
        Math.max(
          0,
          Number(
            this.guestCount || 0
          )
        );

      this.durationMinutes =
        Math.max(
          0,
          Number(
            this.durationMinutes || 0
          )
        );

      this.pricePerHour =
        Math.max(
          0,
          Number(
            this.pricePerHour || 0
          )
        );

      this.basePrice =
        Math.max(
          0,
          Number(
            this.basePrice || 0
          )
        );

      this.platformFee =
        Math.max(
          0,
          Number(
            this.platformFee || 0
          )
        );

      this.taxAmount =
        Math.max(
          0,
          Number(
            this.taxAmount || 0
          )
        );

      this.discountAmount =
        Math.max(
          0,
          Number(
            this.discountAmount || 0
          )
        );

      if (
        !this.subtotal ||
        Number(
          this.subtotal
        ) <= 0
      ) {
        if (
          this.pricePerHour > 0
        ) {
          this.subtotal =
            this.pricePerHour *
            this.hoursBooked;
        } else {
          this.subtotal =
            this.basePrice ||
            this.totalPrice ||
            this.totalAmount ||
            0;
        }
      }

      this.subtotal =
        Math.max(
          0,
          Number(
            this.subtotal || 0
          )
        );

      const calculatedTotal =
        Math.max(
          0,
          this.subtotal +
            this.platformFee +
            this.taxAmount -
            this.discountAmount
        );

      if (
        !this.totalPrice ||
        Number(
          this.totalPrice
        ) <= 0
      ) {
        this.totalPrice =
          Number(
            this.totalAmount ||
            calculatedTotal
          );
      }

      if (
        !this.totalAmount ||
        Number(
          this.totalAmount
        ) <= 0
      ) {
        this.totalAmount =
          Number(
            this.totalPrice ||
            calculatedTotal
          );
      }

      this.totalPrice =
        Math.max(
          0,
          Number(
            this.totalPrice || 0
          )
        );

      this.totalAmount =
        Math.max(
          0,
          Number(
            this.totalAmount || 0
          )
        );

      this.otpAttempts =
        Math.max(
          0,
          Number(
            this.otpAttempts || 0
          )
        );

      this.status =
        this.status
          ?.toString()
          .trim()
          .toLowerCase()
          .replaceAll("-", "_")
          .replaceAll(" ", "_") ||
        BOOKING_STATUSES.PENDING;

      this.paymentMethod =
        this.paymentMethod
          ?.toString()
          .trim()
          .toUpperCase() ||
        PAYMENT_METHODS.COD;

      this.paymentStatus =
        this.paymentStatus
          ?.toString()
          .trim()
          .toLowerCase() ||
        PAYMENT_STATUSES.PENDING;

      this.currency =
        this.currency
          ?.toString()
          .trim()
          .toUpperCase() ||
        "INR";

      this.couponCode =
        this.couponCode
          ?.toString()
          .trim()
          .toUpperCase() ||
        "";

      // =================================================
      // CANONICAL BOOKING CHAT ROOM
      // =================================================

      if (this._id) {
        /*
         * Every Booking Chat uses exactly one canonical
         * room identifier. This also repairs older records
         * with empty or non-prefixed room IDs when saved.
         */
        this.chatRoomId =
          `booking:${this._id.toString()}`;
      }

      // =================================================
      // BOOKING NUMBER
      // =================================================

      if (
        !this.bookingNumber &&
        this._id
      ) {
        const suffix =
          this._id
            .toString()
            .slice(-8)
            .toUpperCase();

        this.bookingNumber =
          `EB-${suffix}`;
      }

      // =================================================
      // CHAT STATE
      // =================================================

      synchronizeChatLifecycle(
        this,
        new Date()
      );

      // =================================================
      // STATUS HISTORY
      // =================================================

      if (
        !Array.isArray(
          this.statusHistory
        )
      ) {
        this.statusHistory = [];
      }

      if (
        this.providerArrived &&
        !this.providerArrivedAt
      ) {
        this.providerArrivedAt =
          new Date();
      }

      if (
        this.isNew &&
        this.statusHistory.length === 0
      ) {
        this.statusHistory.push({
          status:
            this.status ||
            BOOKING_STATUSES.PENDING,

          changedBy:
            this.user ||
            null,

          note:
            "Booking created",

          changedAt:
            new Date(),
        });
      }

      return next();
    } catch (error) {
      return next(error);
    }
  }
);

// =====================================================
// STATUS VALIDATION / TIMESTAMP SYNCHRONIZATION
// =====================================================

bookingSchema.pre(
  "save",
  function synchronizeStatusTimestamp(
    next
  ) {
    try {
      const now =
        new Date();

      const statusModified =
        this.isModified(
          "status"
        );

      /*
       * Validate and synchronize lifecycle timestamps
       * whenever the status changes.
       */
      if (statusModified) {
        switch (this.status) {
          case BOOKING_STATUSES.PENDING:
            /*
             * Pending is the normal initial state.
             * Do not reset Provider/OTP state here on every
             * save unless this is a new Booking. Explicit
             * workflow methods/controllers own those resets.
             */
            break;

          case BOOKING_STATUSES.ACCEPTED:
            this.acceptedAt =
              this.acceptedAt ||
              now;

            this.rejectedAt =
              null;

            this.rejectionReason =
              "";

            break;

          case BOOKING_STATUSES.OTP_VERIFIED:
            if (
              this.providerArrived !==
              true
            ) {
              return next(
                new Error(
                  "Provider must arrive at the service location before OTP verification"
                )
              );
            }

            if (
              this.otpVerified !==
              true
            ) {
              return next(
                new Error(
                  "Service OTP must be verified before setting OTP verified status"
                )
              );
            }

            this.otpVerifiedAt =
              this.otpVerifiedAt ||
              now;

            break;

          case BOOKING_STATUSES.REJECTED:
            this.rejectedAt =
              this.rejectedAt ||
              now;

            break;

          case BOOKING_STATUSES.IN_PROGRESS:
            if (
              this.providerArrived !==
              true
            ) {
              return next(
                new Error(
                  "Provider must arrive at the service location before starting the service"
                )
              );
            }

            if (
              this.otpVerified !==
              true
            ) {
              return next(
                new Error(
                  "Service OTP must be verified before starting the service"
                )
              );
            }

            this.startedAt =
              this.startedAt ||
              now;

            break;

          case BOOKING_STATUSES.COMPLETED:
            if (
              this.otpVerified !==
              true
            ) {
              return next(
                new Error(
                  "Service OTP must be verified before completing the service"
                )
              );
            }

            if (!this.startedAt) {
              return next(
                new Error(
                  "Service must be started before it can be completed"
                )
              );
            }

            this.completedAt =
              this.completedAt ||
              now;

            {
              const startedTime =
                new Date(
                  this.startedAt
                ).getTime();

              const completedTime =
                new Date(
                  this.completedAt
                ).getTime();

              if (
                !Number.isNaN(
                  startedTime
                ) &&
                !Number.isNaN(
                  completedTime
                )
              ) {
                this.durationMinutes =
                  Math.max(
                    0,
                    Math.round(
                      (
                        completedTime -
                        startedTime
                      ) /
                        60000
                    )
                  );
              }
            }

            if (
              this.paymentMethod ===
                PAYMENT_METHODS.COD &&
              this.paymentStatus ===
                PAYMENT_STATUSES.PENDING
            ) {
              this.paymentStatus =
                PAYMENT_STATUSES.PAID;

              this.paidAt =
                this.paidAt ||
                now;
            }

            if (
              !this.invoiceNumber
            ) {
              this.invoiceNumber =
                `INV-${
                  this.bookingNumber ||
                  this._id.toString()
                }`;
            }

            this.invoiceGeneratedAt =
              this.invoiceGeneratedAt ||
              now;

            break;

          case BOOKING_STATUSES.CANCELLED:
            this.cancelledAt =
              this.cancelledAt ||
              now;

            break;

          default:
            break;
        }
      }

      /*
       * Chat state remains synchronized even if the
       * controller changes chatEnabled manually.
       * The booking lifecycle is the authority.
       */
      synchronizeChatLifecycle(
        this,
        now
      );

      return next();
    } catch (error) {
      return next(error);
    }
  }
);

// =====================================================
// RESET ARRIVAL / OTP WHEN PROVIDER CHANGES
// =====================================================

bookingSchema.pre(
  "save",
  function synchronizeProviderChange(
    next
  ) {
    try {
      if (
        !this.isNew &&
        this.isModified(
          "provider"
        )
      ) {
        this.providerArrived =
          false;

        this.providerArrivedAt =
          null;

        this.providerArrivalDistanceMeters =
          null;

        this.providerArrivalVerified =
          false;

        this.providerArrivalLocation = {
          type: "Point",
          coordinates: [0, 0],
        };

        /*
         * A newly assigned Provider must verify the OTP
         * again before starting the service.
         */
        this.otpVerified =
          false;

        this.otpVerifiedAt =
          null;

        this.otpVerifiedBy =
          null;

        this.otpAttempts =
          0;

        this.otpLockedUntil =
          null;

        /*
         * The Booking itself remains the same, so the Chat
         * room ID and existing MongoDB message history
         * remain unchanged.
         */
        this.chatRoomId =
          this._id
            ? `booking:${this._id.toString()}`
            : "";

        synchronizeChatLifecycle(
          this,
          new Date()
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  }
);

// =====================================================
// HIDE SENSITIVE OTP FIELDS
// =====================================================

const hideSensitiveBookingFields = (
  document,
  returnedObject
) => {
  delete returnedObject.serviceOtpHash;
  delete returnedObject.serviceOtpDisplay;
  delete returnedObject.serviceOtpExpiresAt;

  return returnedObject;
};

bookingSchema.set(
  "toJSON",
  {
    virtuals: true,

    transform:
      hideSensitiveBookingFields,
  }
);

bookingSchema.set(
  "toObject",
  {
    virtuals: true,

    transform:
      hideSensitiveBookingFields,
  }
);

// =====================================================
// SOFT DELETE FILTER
// =====================================================

bookingSchema.pre(
  /^find/,
  function excludeDeletedBookings(
    next
  ) {
    const options =
      this.getOptions?.() ||
      {};

    const currentQuery =
      this.getQuery();

    if (
      !options.includeDeleted &&
      currentQuery.deletedAt ===
        undefined
    ) {
      this.where({
        deletedAt: null,
      });
    }

    return next();
  }
);

// =====================================================
// INDEXES
// =====================================================

bookingSchema.index({
  user: 1,
  createdAt: -1,
});

bookingSchema.index({
  customer: 1,
  createdAt: -1,
});

bookingSchema.index({
  customer: 1,
  provider: 1,
  chatEnabled: 1,
  updatedAt: -1,
});

bookingSchema.index({
  provider: 1,
  createdAt: -1,
});

bookingSchema.index({
  provider: 1,
  status: 1,
  bookingDate: 1,
});

bookingSchema.index({
  provider: 1,
  status: 1,
  providerArrived: 1,
  createdAt: -1,
});

bookingSchema.index({
  user: 1,
  status: 1,
  createdAt: -1,
});

bookingSchema.index({
  customer: 1,
  status: 1,
  createdAt: -1,
});

bookingSchema.index({
  service: 1,
  createdAt: -1,
});

/*
 * Supports active-slot availability lookups.
 */
bookingSchema.index({
  service: 1,
  provider: 1,
  bookingDate: 1,
  bookingTime: 1,
  status: 1,
});

bookingSchema.index({
  bookingDate: 1,
  status: 1,
});

bookingSchema.index({
  paymentStatus: 1,
  createdAt: -1,
});

bookingSchema.index({
  provider: 1,
  paymentStatus: 1,
  createdAt: -1,
});

bookingSchema.index({
  provider: 1,
  bookingDate: 1,
  bookingTime: 1,
});

bookingSchema.index(
  {
    chatRoomId: 1,
  },
  {
    sparse: true,
  }
);

bookingSchema.index({
  locationPoint:
    "2dsphere",
});

bookingSchema.index({
  providerArrivalLocation:
    "2dsphere",
});

bookingSchema.index({
  otpVerified: 1,
  status: 1,
});

// =====================================================
// MODEL
// =====================================================

const Booking =
  mongoose.models.Booking ||
  mongoose.model(
    "Booking",
    bookingSchema
  );

export default Booking;