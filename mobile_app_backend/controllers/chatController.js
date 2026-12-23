import mongoose from "mongoose";

import Booking, {
  BOOKING_STATUSES,
} from "../models/Booking.js";

import Chat from "../models/chat.js";
import Message from "../models/Message.js";
import Negotiation from "../models/Negotiation.js";

// =====================================================
// CONSTANTS
// =====================================================

const BOOKING_ROOM_PREFIX = "booking:";
const NEGOTIATION_ROOM_PREFIX = "negotiation:";

const TERMINAL_CHAT_STATUSES = [
  BOOKING_STATUSES.COMPLETED,
  BOOKING_STATUSES.CANCELLED,
  BOOKING_STATUSES.REJECTED,
];

// =====================================================
// COMMON HELPERS
// =====================================================

const getAuthenticatedUserId = (req) => {
  return (
    req.user?._id?.toString() ||
    req.user?.id?.toString() ||
    ""
  );
};

const getAuthenticatedUserRole = (req) => {
  return (
    req.user?.role
      ?.toString()
      .trim()
      .toLowerCase() ||
    ""
  );
};

const normalizeString = (
  value,
  fallback = ""
) => {
  if (
    value === null ||
    value === undefined
  ) {
    return fallback;
  }

  const normalizedValue =
    value.toString().trim();

  return normalizedValue || fallback;
};

const normalizeNumber = (
  value,
  fallback = 0
) => {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return fallback;
  }

  const parsedValue = Number(value);

  return Number.isFinite(parsedValue)
    ? parsedValue
    : fallback;
};

const normalizeBoolean = (
  value,
  fallback = false
) => {
  if (value === null || value === undefined) {
    return fallback;
  }

  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    return value !== 0;
  }

  const normalized =
    value.toString().trim().toLowerCase();

  if (
    normalized === "true" ||
    normalized === "1" ||
    normalized === "yes"
  ) {
    return true;
  }

  if (
    normalized === "false" ||
    normalized === "0" ||
    normalized === "no"
  ) {
    return false;
  }

  return fallback;
};

const isValidObjectId = (value) => {
  return mongoose.Types.ObjectId.isValid(
    value
  );
};

const getDocumentId = (value) => {
  if (!value) {
    return "";
  }

  if (typeof value === "string") {
    return value.trim();
  }

  if (value._id) {
    return value._id.toString();
  }

  if (value.id) {
    return value.id.toString();
  }

  return value.toString();
};

const asPlainObject = (document) => {
  if (!document) {
    return null;
  }

  if (
    typeof document.toObject === "function"
  ) {
    return document.toObject({
      virtuals: true,
    });
  }

  return {
    ...document,
  };
};

// =====================================================
// ROOM HELPERS
// =====================================================

const normalizeBookingRoomId = (value) => {
  const rawValue =
    normalizeString(value);

  if (!rawValue) {
    return "";
  }

  if (
    rawValue.startsWith(
      BOOKING_ROOM_PREFIX
    )
  ) {
    const bookingId =
      rawValue
        .substring(
          BOOKING_ROOM_PREFIX.length
        )
        .trim();

    if (!isValidObjectId(bookingId)) {
      return "";
    }

    return `${BOOKING_ROOM_PREFIX}${bookingId}`;
  }

  if (isValidObjectId(rawValue)) {
    return `${BOOKING_ROOM_PREFIX}${rawValue}`;
  }

  return "";
};

const normalizeNegotiationRoomId = (
  value
) => {
  const rawValue =
    normalizeString(value);

  if (!rawValue) {
    return "";
  }

  if (
    rawValue.startsWith(
      NEGOTIATION_ROOM_PREFIX
    )
  ) {
    const conversationId =
      rawValue
        .substring(
          NEGOTIATION_ROOM_PREFIX.length
        )
        .trim();

    if (!conversationId) {
      return "";
    }

    return `${NEGOTIATION_ROOM_PREFIX}${conversationId}`;
  }

  return "";
};

const normalizeRoomId = (value) => {
  const rawValue =
    normalizeString(value);

  if (!rawValue) {
    return "";
  }

  if (
    rawValue.startsWith(
      BOOKING_ROOM_PREFIX
    )
  ) {
    return normalizeBookingRoomId(
      rawValue
    );
  }

  if (
    rawValue.startsWith(
      NEGOTIATION_ROOM_PREFIX
    )
  ) {
    return normalizeNegotiationRoomId(
      rawValue
    );
  }

  if (isValidObjectId(rawValue)) {
    return `${BOOKING_ROOM_PREFIX}${rawValue}`;
  }

  return "";
};

const extractBookingId = (
  roomId,
  bookingId
) => {
  const normalizedBookingId =
    normalizeString(bookingId);

  if (
    normalizedBookingId &&
    isValidObjectId(
      normalizedBookingId
    )
  ) {
    return normalizedBookingId;
  }

  const normalizedRoomId =
    normalizeString(roomId);

  if (
    normalizedRoomId.startsWith(
      BOOKING_ROOM_PREFIX
    )
  ) {
    const value =
      normalizedRoomId
        .substring(
          BOOKING_ROOM_PREFIX.length
        )
        .trim();

    if (isValidObjectId(value)) {
      return value;
    }
  }

  if (
    isValidObjectId(
      normalizedRoomId
    )
  ) {
    return normalizedRoomId;
  }

  return "";
};

const isBookingRoom = (roomId) => {
  return normalizeString(
    roomId
  ).startsWith(
    BOOKING_ROOM_PREFIX
  );
};

const isNegotiationRoom = (roomId) => {
  return normalizeString(
    roomId
  ).startsWith(
    NEGOTIATION_ROOM_PREFIX
  );
};

const createNegotiationRoomId = () => {
  const id =
    new mongoose.Types.ObjectId();

  return `${NEGOTIATION_ROOM_PREFIX}${id.toString()}`;
};

// =====================================================
// PAGINATION
// =====================================================

const getPagination = (req) => {
  const page = Math.max(
    1,
    Math.floor(
      normalizeNumber(
        req.query.page,
        1
      )
    )
  );

  const requestedLimit = Math.max(
    1,
    Math.floor(
      normalizeNumber(
        req.query.limit,
        50
      )
    )
  );

  const limit = Math.min(
    requestedLimit,
    100
  );

  return {
    page,
    limit,
    skip:
      (page - 1) * limit,
  };
};

// =====================================================
// ERROR HELPERS
// =====================================================

const sendError = (
  res,
  statusCode,
  message,
  extra = {}
) => {
  return res
    .status(statusCode)
    .json({
      success: false,
      message,
      msg: message,
      ...extra,
    });
};

const sendControllerError = (
  res,
  label,
  error
) => {
  console.error(
    `${label}:`,
    error
  );

  if (
    error?.name ===
    "CastError"
  ) {
    return sendError(
      res,
      400,
      "Invalid identifier"
    );
  }

  if (
    error?.name ===
    "ValidationError"
  ) {
    const errors =
      Object.values(
        error.errors || {}
      ).map(
        (item) =>
          item.message
      );

    return res.status(400).json({
      success: false,
      message:
        errors[0] ||
        "Chat validation failed",
      msg:
        errors[0] ||
        "Chat validation failed",
      errors,
    });
  }

  return sendError(
    res,
    500,
    error?.message ||
      "Internal server error"
  );
};

// =====================================================
// SERIALIZATION
// =====================================================

const serializeDirectMessage = (
  document
) => {
  const value =
    asPlainObject(document);

  if (!value) {
    return null;
  }

  return {
    ...value,

    id:
      value._id?.toString() ||
      value.id?.toString() ||
      "",

    senderId:
      getDocumentId(
        value.sender ||
          value.senderId
      ),

    receiverId:
      getDocumentId(
        value.receiver ||
          value.receiverId
      ),

    message:
      value.message ||
      value.text ||
      value.content ||
      "",
  };
};

const serializeRoomMessage = (
  document
) => {
  const value =
    asPlainObject(document);

  if (!value) {
    return null;
  }

  const bookingId =
    getDocumentId(
      value.bookingId
    );

  let roomId =
    normalizeString(
      value.roomId
    );

  if (!roomId && bookingId) {
    roomId =
      `${BOOKING_ROOM_PREFIX}${bookingId}`;
  }

  return {
    ...value,

    id:
      value._id?.toString() ||
      value.id?.toString() ||
      "",

    bookingId,

    roomId,

    serviceId:
      getDocumentId(
        value.serviceId
      ),

    senderId:
      getDocumentId(
        value.senderId ||
          value.sender
      ),

    receiverId:
      getDocumentId(
        value.receiverId ||
          value.receiver
      ),

    message:
      value.message ||
      value.text ||
      value.content ||
      "",

    isRead:
      value.isRead === true ||
      value.read === true,

    delivered:
      value.delivered === true,

    negotiationMode:
      value.negotiationMode === true ||
      isNegotiationRoom(roomId),
  };
};

// =====================================================
// SOCKET HELPERS
// =====================================================

const emitSocketEvent = (
  roomNames,
  eventName,
  data
) => {
  const io = global.io;

  if (!io) {
    return;
  }

  const uniqueRooms = [
    ...new Set(
      roomNames
        .map(
          (room) =>
            normalizeString(room)
        )
        .filter(Boolean)
    ),
  ];

  for (
    const roomName of
    uniqueRooms
  ) {
    io.to(roomName).emit(
      eventName,
      data
    );
  }
};

const emitMessageCreated = (
  message
) => {
  if (!message) {
    return;
  }

  const rooms = [
    message.roomId,

    message.bookingId
      ? `${BOOKING_ROOM_PREFIX}${message.bookingId}`
      : "",

    message.bookingId,

    message.senderId
      ? `user:${message.senderId}`
      : "",

    message.senderId
      ? `provider:${message.senderId}`
      : "",

    message.receiverId
      ? `user:${message.receiverId}`
      : "",

    message.receiverId
      ? `provider:${message.receiverId}`
      : "",
  ];

  emitSocketEvent(
    rooms,
    "newMessage",
    message
  );

  emitSocketEvent(
    rooms,
    "receiveMessage",
    message
  );

  emitSocketEvent(
    rooms,
    "newRoomMessage",
    message
  );

  if (message.receiverId) {
    emitSocketEvent(
      [
        `user:${message.receiverId}`,
        `provider:${message.receiverId}`,
      ],
      "newMessageNotification",
      message
    );
  }
};

const emitReadReceipt = (
  message
) => {
  if (!message) {
    return;
  }

  const rooms = [
    message.roomId,

    message.bookingId
      ? `${BOOKING_ROOM_PREFIX}${message.bookingId}`
      : "",

    message.senderId
      ? `user:${message.senderId}`
      : "",

    message.senderId
      ? `provider:${message.senderId}`
      : "",

    message.receiverId
      ? `user:${message.receiverId}`
      : "",

    message.receiverId
      ? `provider:${message.receiverId}`
      : "",
  ];

  emitSocketEvent(
    rooms,
    "messageRead",
    message
  );
};

// =====================================================
// BOOKING CHAT RULES
// =====================================================

const canUseBookingChat = (
  booking
) => {
  if (!booking) {
    return false;
  }

  if (
    booking.chatEnabled !==
    true
  ) {
    return false;
  }

  if (
    TERMINAL_CHAT_STATUSES.includes(
      booking.status
    )
  ) {
    return false;
  }

  return true;
};

const canViewBookingChatHistory = (
  booking
) => {
  if (!booking) {
    return false;
  }

  return TERMINAL_CHAT_STATUSES.includes(
    booking.status
  );
};

// =====================================================
// BOOKING ACCESS
// =====================================================

const getBookingForChat =
  async (bookingId) => {
    if (
      !bookingId ||
      !isValidObjectId(
        bookingId
      )
    ) {
      return null;
    }

    return Booking.findById(
      bookingId
    )
      .populate(
        "user",
        "firstName lastName name fullName email phone mobile profileImage role isOnline"
      )
      .populate(
        "customer",
        "firstName lastName name fullName email phone mobile profileImage role isOnline"
      )
      .populate(
        "provider",
        "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
      )
      .populate(
        "service",
        "name title image imageUrl images"
      );
  };

const getBookingParticipantData = (
  booking,
  currentUserId
) => {
  const customer =
    booking?.customer ||
    booking?.user;

  const provider =
    booking?.provider;

  const customerId =
    getDocumentId(customer);

  const providerId =
    getDocumentId(provider);

  const isCustomer =
    customerId ===
    currentUserId;

  const isProvider =
    providerId ===
    currentUserId;

  return {
    customer,
    provider,
    customerId,
    providerId,
    isCustomer,
    isProvider,

    hasAccess:
      isCustomer ||
      isProvider,

    otherUser:
      isCustomer
        ? provider
        : customer,

    otherUserId:
      isCustomer
        ? providerId
        : customerId,
  };
};

const validateBookingChatAccess =
  async ({
    bookingId,
    currentUserId,
    role,
    requireWriteAccess = false,
  }) => {
    const booking =
      await getBookingForChat(
        bookingId
      );

    if (!booking) {
      return {
        success: false,
        statusCode: 404,
        message:
          "Booking not found",
      };
    }

    const participantData =
      getBookingParticipantData(
        booking,
        currentUserId
      );

    const isAdmin =
      role === "admin" ||
      role === "super_admin";

    if (
      !participantData.hasAccess &&
      !isAdmin
    ) {
      return {
        success: false,
        statusCode: 403,
        message:
          "You do not have access to this booking chat",
      };
    }

    const roomId =
      normalizeBookingRoomId(
        booking.chatRoomId ||
          booking._id.toString()
      );

    if (!roomId) {
      return {
        success: false,
        statusCode: 409,
        message:
          "Booking chat room is not configured",
      };
    }

    // =================================================
    // IMPORTANT
    //
    // NO OTP CHECK HERE.
    //
    // Booking Chat is controlled by chatEnabled.
    //
    // Example:
    //
    // status: pending
    // chatEnabled: true
    //
    // => Chat is writable.
    // =================================================

    const canWrite =
      canUseBookingChat(
        booking
      );

    const canReadHistory =
      canViewBookingChatHistory(
        booking
      );

    if (
      !canWrite &&
      !canReadHistory
    ) {
      return {
        success: false,
        statusCode: 403,
        message:
          "Chat is unavailable for this booking",
      };
    }

    if (
      requireWriteAccess &&
      !canWrite
    ) {
      return {
        success: false,
        statusCode: 403,
        message:
          "This booking chat is read-only",
      };
    }

    return {
      success: true,
      booking,
      participantData,
      roomId,

      chatEnabled:
        canWrite,

      readOnly:
        !canWrite &&
        canReadHistory,
    };
  };

// =====================================================
// MESSAGE QUERY POPULATION
// =====================================================

const populateRoomMessageQuery = (
  query
) => {
  return query
    .populate(
      "bookingId",
      "bookingNumber status chatRoomId chatEnabled"
    )
    .populate(
      "senderId",
      "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
    )
    .populate(
      "receiverId",
      "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
    )
    .populate(
      "sender",
      "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
    )
    .populate(
      "receiver",
      "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
    );
};

// =====================================================
// NEGOTIATION HELPERS
// =====================================================

const getNegotiationMessages =
  async ({
    roomId,
    userId,
    page = 1,
    limit = 50,
  }) => {
    const skip =
      (page - 1) * limit;

    const filter = {
      roomId,

      deletedAt: null,

      $or: [
        {
          senderId:
            userId,
        },
        {
          receiverId:
            userId,
        },
      ],
    };

    const [
      total,
      messages,
    ] = await Promise.all([
      Message.countDocuments(
        filter
      ),

      populateRoomMessageQuery(
        Message.find(filter)
          .sort({
            createdAt: -1,
          })
          .skip(skip)
          .limit(limit)
      ),
    ]);

    return {
      total,

      messages:
        messages
          .reverse()
          .map(
            serializeRoomMessage
          )
          .filter(Boolean),
    };
  };

const findNegotiationParticipantIds =
  async (roomId) => {
    const message =
      await Message.findOne({
        roomId,
        negotiationMode: true,
        deletedAt: null,
      })
        .sort({
          createdAt: 1,
        });

    if (!message) {
      return {
        customerId: "",
        providerId: "",
      };
    }

    const senderId =
      getDocumentId(
        message.senderId ||
          message.sender
      );

    const receiverId =
      getDocumentId(
        message.receiverId ||
          message.receiver
      );

    const senderRole =
      normalizeString(
        message.senderRole
      ).toLowerCase();

    if (
      senderRole === "provider"
    ) {
      return {
        customerId:
          receiverId,
        providerId:
          senderId,
      };
    }

    return {
      customerId:
        senderId,
      providerId:
        receiverId,
    };
  };

// =====================================================
// OPEN NEGOTIATION
//
// POST /api/chat/negotiation
// =====================================================

export const openNegotiation =
  async (req, res) => {
    try {
      const customerId =
        getAuthenticatedUserId(
          req
        );

      const role =
        getAuthenticatedUserRole(req);

      if (
        role &&
        role !== "user" &&
        role !== "customer"
      ) {
        return sendError(
          res,
          403,
          "Only customers can open negotiations"
        );
      }

      if (
        !customerId ||
        !isValidObjectId(
          customerId
        )
      ) {
        return sendError(
          res,
          401,
          "Authentication required"
        );
      }

      const serviceId =
        normalizeString(
          req.body.serviceId
        );

      const providerId =
        normalizeString(
          req.body.providerId
        );

      const topic =
        normalizeString(
          req.body.topic,
          "general"
        );

      const bookingDate =
        normalizeString(
          req.body.bookingDate
        );

      const bookingTime =
        normalizeString(
          req.body.bookingTime
        );

      if (
        !serviceId ||
        !isValidObjectId(
          serviceId
        )
      ) {
        return sendError(
          res,
          400,
          "A valid service ID is required"
        );
      }

      if (
        !providerId ||
        !isValidObjectId(
          providerId
        )
      ) {
        return sendError(
          res,
          400,
          "A valid provider ID is required"
        );
      }

      if (
        providerId ===
        customerId
      ) {
        return sendError(
          res,
          400,
          "You cannot negotiate with yourself"
        );
      }

      // =================================================
      // REUSE EXISTING NEGOTIATION ROOM
      //
      // Room metadata is carried by existing messages.
      //
      // If no message exists yet, create a lightweight
      // system-style starter record so the room becomes
      // discoverable by both participants.
      // =================================================

      const existingMessage =
        await Message.findOne({
          serviceId,
          negotiationMode: true,
          deletedAt: null,

          $or: [
            {
              senderId:
                customerId,
              receiverId:
                providerId,
            },
            {
              senderId:
                providerId,
              receiverId:
                customerId,
            },
          ],
        }).sort({
          createdAt: -1,
        });

      let roomId =
        normalizeString(
          existingMessage?.roomId
        );

      if (
        !roomId ||
        !isNegotiationRoom(
          roomId
        )
      ) {
        roomId =
          createNegotiationRoomId();
      }

      await Negotiation.findOneAndUpdate(
        { roomId },
        {
          $set: {
            roomId,
            customer: customerId,
            provider: providerId,
            service: serviceId,
          },
          $setOnInsert: {
            status: "open",
            currentRound: 0,
          },
        },
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
        }
      );

      const room = {
        id:
          roomId,

        roomId,

        chatRoomId:
          roomId,

        type:
          "negotiation",

        chatType:
          "negotiation",

        negotiationMode:
          true,

        serviceId,

        providerId,

        customerId,

        topic,

        negotiationTopic:
          topic,

        bookingDate:
          bookingDate ||
          null,

        bookingTime:
          bookingTime ||
          null,

        chatEnabled:
          true,

        readOnly:
          false,

        createdAt:
          existingMessage?.createdAt ||
          new Date(),

        updatedAt:
          existingMessage?.updatedAt ||
          new Date(),
      };

      return res.status(
        existingMessage
          ? 200
          : 201
      ).json({
        success: true,

        message:
          existingMessage
            ? "Negotiation chat opened successfully"
            : "Negotiation chat created successfully",

        room,
        chatRoom: room,
        conversation: room,
        negotiation: room,
        data: room,
      });
    } catch (error) {
      return sendControllerError(
        res,
        "Open Negotiation Error",
        error
      );
    }
  };

// =====================================================
// NEGOTIATION STATE AND PRICE OFFERS
// =====================================================

const getAuthorizedNegotiation = async (roomId, userId) => {
  const normalizedRoomId = normalizeNegotiationRoomId(roomId);
  if (!normalizedRoomId) return { error: "A valid negotiation room is required" };

  const negotiation = await Negotiation.findOne({ roomId: normalizedRoomId });
  if (!negotiation) return { error: "Negotiation not found", statusCode: 404 };

  const customerId = negotiation.customer?.toString();
  const providerId = negotiation.provider?.toString();
  if (customerId !== userId && providerId !== userId) {
    return { error: "Only negotiation participants can access this conversation", statusCode: 403 };
  }

  return { negotiation };
};

export const getNegotiation = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      return sendError(res, 401, "Authentication required");
    }

    const authorized = await getAuthorizedNegotiation(req.params.roomId, userId);
    if (authorized.error) {
      return sendError(res, authorized.statusCode || 400, authorized.error);
    }

    const offers = await Message.find({
      roomId: authorized.negotiation.roomId,
      negotiationMode: true,
      negotiationKind: { $in: ["offer", "counter", "accept", "reject", "lock"] },
      deletedAt: null,
    })
      .sort({ createdAt: 1 })
      .select("_id senderId receiverId negotiationKind offerAmount offerCurrency offerRound offerStatus offerParentId createdAt");

    return res.status(200).json({
      success: true,
      negotiation: authorized.negotiation,
      offers,
      data: authorized.negotiation,
    });
  } catch (error) {
    return sendControllerError(res, "Get Negotiation Error", error);
  }
};

export const createNegotiationOffer = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      return sendError(res, 401, "Authentication required");
    }

    const authorized = await getAuthorizedNegotiation(req.params.roomId, userId);
    if (authorized.error) {
      return sendError(res, authorized.statusCode || 400, authorized.error);
    }

    const negotiation = authorized.negotiation;
    if (["accepted", "locked", "rejected", "cancelled"].includes(negotiation.status)) {
      return sendError(res, 409, "Negotiation is closed", { status: negotiation.status });
    }

    const amount = normalizeNumber(req.body.amount ?? req.body.offerAmount, -1);
    if (!Number.isFinite(amount) || amount <= 0) {
      return sendError(res, 400, "A valid offer amount is required");
    }

    const parentId = normalizeString(req.body.offerParentId);
    let parentOffer = null;
    if (parentId) {
      if (!isValidObjectId(parentId)) {
        return sendError(res, 400, "Invalid parent offer ID");
      }
      parentOffer = await Message.findOne({
        _id: parentId,
        roomId: negotiation.roomId,
        negotiationMode: true,
        offerStatus: "open",
        deletedAt: null,
      });
      if (!parentOffer) {
        return sendError(res, 404, "The parent offer is unavailable or already closed");
      }
    }

    negotiation.currentRound = Number(negotiation.currentRound || 0) + 1;
    await negotiation.save();

    await Message.updateMany(
      {
        roomId: negotiation.roomId,
        negotiationMode: true,
        offerStatus: "open",
        deletedAt: null,
      },
      { $set: { offerStatus: "superseded" } }
    );

    const receiverId =
      negotiation.customer.toString() === userId
        ? negotiation.provider
        : negotiation.customer;

    const offerKind = parentOffer ? "counter" : "offer";
    const offer = await Message.create({
      roomId: negotiation.roomId,
      senderId: userId,
      receiverId,
      sender: userId,
      receiver: receiverId,
      serviceId: negotiation.service,
      negotiationMode: true,
      negotiationKind: offerKind,
      offerAmount: amount,
      offerCurrency: normalizeString(req.body.currency, "INR").toUpperCase(),
      offerRound: negotiation.currentRound,
      offerStatus: "open",
      offerParentId: parentOffer?._id || null,
      message: `${offerKind === "counter" ? "Counter offer" : "Price offer"}: ${amount}`,
      text: `${offerKind === "counter" ? "Counter offer" : "Price offer"}: ${amount}`,
      content: `${offerKind === "counter" ? "Counter offer" : "Price offer"}: ${amount}`,
      messageType: "text",
      senderRole: getAuthenticatedUserRole(req) === "provider" ? "provider" : "customer",
    });

    const data = serializeRoomMessage(await populateRoomMessageQuery(Message.findById(offer._id)));
    emitMessageCreated(data);

    return res.status(201).json({
      success: true,
      message: "Price offer created",
      offer: data,
      negotiation,
      data,
    });
  } catch (error) {
    return sendControllerError(res, "Create Negotiation Offer Error", error);
  }
};

export const proposeNegotiationSchedule = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      return sendError(res, 401, "Authentication required");
    }

    const authorized = await getAuthorizedNegotiation(req.params.roomId, userId);
    if (authorized.error) {
      return sendError(res, authorized.statusCode || 400, authorized.error);
    }

    const negotiation = authorized.negotiation;
    if (["accepted", "locked", "cancelled"].includes(negotiation.status)) {
      return sendError(res, 409, "Negotiation is closed", { status: negotiation.status });
    }

    const proposedDate = normalizeString(req.body.bookingDate);
    const proposedTime = normalizeString(req.body.bookingTime);
    const proposedDuration = normalizeString(req.body.duration);
    const parsedDate = proposedDate ? new Date(proposedDate) : null;

    if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
      return sendError(res, 400, "A valid proposed booking date is required");
    }
    if (!proposedTime) {
      return sendError(res, 400, "A valid proposed booking time is required");
    }

    const dayStart = new Date(parsedDate);
    dayStart.setHours(0, 0, 0, 0);
    const nextDay = new Date(dayStart);
    nextDay.setDate(nextDay.getDate() + 1);

    const conflict = await Booking.findOne({
      provider: negotiation.provider,
      bookingDate: {
        $gte: dayStart,
        $lt: nextDay,
      },
      bookingTime: proposedTime,
      status: { $nin: ["cancelled", "rejected", "completed"] },
      deletedAt: null,
    }).select("_id bookingNumber status");

    if (conflict) {
      return sendError(res, 409, "The proposed date and time conflict with an existing booking", {
        conflictBookingId: conflict._id,
      });
    }

    const receiverId =
      negotiation.customer.toString() === userId
        ? negotiation.provider
        : negotiation.customer;

    const proposal = await Message.create({
      roomId: negotiation.roomId,
      senderId: userId,
      receiverId,
      sender: userId,
      receiver: receiverId,
      serviceId: negotiation.service,
      negotiationMode: true,
      negotiationKind: "schedule",
      proposedBookingDate: parsedDate,
      proposedBookingTime: proposedTime,
      proposedDuration,
      offerStatus: "open",
      message: `Schedule proposal: ${parsedDate.toISOString().slice(0, 10)} ${proposedTime}`,
      text: `Schedule proposal: ${parsedDate.toISOString().slice(0, 10)} ${proposedTime}`,
      content: `Schedule proposal: ${parsedDate.toISOString().slice(0, 10)} ${proposedTime}`,
      messageType: "text",
      senderRole: getAuthenticatedUserRole(req) === "provider" ? "provider" : "customer",
    });

    negotiation.proposedBookingDate = parsedDate;
    negotiation.proposedBookingTime = proposedTime;
    negotiation.proposedDuration = proposedDuration;
    await negotiation.save();

    const data = serializeRoomMessage(await populateRoomMessageQuery(Message.findById(proposal._id)));
    emitMessageCreated(data);

    return res.status(201).json({
      success: true,
      message: "Schedule proposal created",
      proposal: data,
      negotiation,
      data,
    });
  } catch (error) {
    return sendControllerError(res, "Propose Negotiation Schedule Error", error);
  }
};

export const respondToNegotiationSchedule = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      return sendError(res, 401, "Authentication required");
    }

    const authorized = await getAuthorizedNegotiation(req.params.roomId, userId);
    if (authorized.error) {
      return sendError(res, authorized.statusCode || 400, authorized.error);
    }

    const negotiation = authorized.negotiation;
    const proposal = await Message.findOne({
      _id: req.params.proposalId,
      roomId: negotiation.roomId,
      negotiationMode: true,
      negotiationKind: "schedule",
      offerStatus: "open",
      deletedAt: null,
    });
    if (!proposal) return sendError(res, 404, "Schedule proposal not found");
    if (proposal.receiverId?.toString() !== userId) {
      return sendError(res, 403, "Only the schedule proposal receiver can respond");
    }

    const action = normalizeString(req.body.action).toLowerCase();
    if (!["accept", "reject"].includes(action)) {
      return sendError(res, 400, "Action must be accept or reject");
    }

    proposal.offerStatus = action === "accept" ? "accepted" : "rejected";
    await proposal.save();

    if (action === "accept") {
      negotiation.proposedBookingDate = proposal.proposedBookingDate;
      negotiation.proposedBookingTime = proposal.proposedBookingTime;
      negotiation.proposedDuration = proposal.proposedDuration;
      await negotiation.save();
    }

    const responseMessage = await Message.create({
      roomId: negotiation.roomId,
      senderId: userId,
      receiverId: proposal.senderId,
      sender: userId,
      receiver: proposal.senderId,
      serviceId: negotiation.service,
      negotiationMode: true,
      negotiationKind: action === "accept" ? "schedule_accept" : "schedule_reject",
      proposedBookingDate: proposal.proposedBookingDate,
      proposedBookingTime: proposal.proposedBookingTime,
      proposedDuration: proposal.proposedDuration,
      offerStatus: action === "accept" ? "accepted" : "rejected",
      offerParentId: proposal._id,
      message: action === "accept" ? "Schedule accepted" : "Schedule rejected",
      text: action === "accept" ? "Schedule accepted" : "Schedule rejected",
      content: action === "accept" ? "Schedule accepted" : "Schedule rejected",
      messageType: "text",
      senderRole: getAuthenticatedUserRole(req) === "provider" ? "provider" : "customer",
    });

    const data = serializeRoomMessage(await populateRoomMessageQuery(Message.findById(responseMessage._id)));
    emitMessageCreated(data);

    return res.status(200).json({
      success: true,
      message: action === "accept" ? "Schedule accepted" : "Schedule rejected",
      negotiation,
      proposal: serializeRoomMessage(proposal),
      response: data,
      data,
    });
  } catch (error) {
    return sendControllerError(res, "Respond Negotiation Schedule Error", error);
  }
};

export const respondToNegotiationOffer = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      return sendError(res, 401, "Authentication required");
    }

    const authorized = await getAuthorizedNegotiation(req.params.roomId, userId);
    if (authorized.error) {
      return sendError(res, authorized.statusCode || 400, authorized.error);
    }

    const negotiation = authorized.negotiation;
    if (["accepted", "locked", "rejected", "cancelled"].includes(negotiation.status)) {
      return sendError(res, 409, "Negotiation is closed", { status: negotiation.status });
    }

    const offer = await Message.findOne({
      _id: req.params.offerId,
      roomId: negotiation.roomId,
      negotiationMode: true,
      negotiationKind: { $in: ["offer", "counter"] },
      deletedAt: null,
    });
    if (!offer) return sendError(res, 404, "Offer not found");

    if (offer.receiverId?.toString() !== userId) {
      return sendError(res, 403, "Only the offer receiver can respond");
    }
    if (offer.offerStatus !== "open") {
      return sendError(res, 409, "Offer is no longer open", { status: offer.offerStatus });
    }

    const action = normalizeString(req.body.action).toLowerCase();
    if (!["accept", "reject"].includes(action)) {
      return sendError(res, 400, "Action must be accept or reject");
    }

    offer.offerStatus = action === "accept" ? "accepted" : "rejected";
    await offer.save();

    const responseMessage = await Message.create({
      roomId: negotiation.roomId,
      senderId: userId,
      receiverId: offer.senderId,
      sender: userId,
      receiver: offer.senderId,
      serviceId: negotiation.service,
      negotiationMode: true,
      negotiationKind: action,
      offerAmount: offer.offerAmount,
      offerCurrency: offer.offerCurrency,
      offerRound: offer.offerRound,
      offerStatus: action === "accept" ? "accepted" : "rejected",
      offerParentId: offer._id,
      message: action === "accept" ? "Offer accepted" : "Offer rejected",
      text: action === "accept" ? "Offer accepted" : "Offer rejected",
      content: action === "accept" ? "Offer accepted" : "Offer rejected",
      messageType: "text",
      senderRole: getAuthenticatedUserRole(req) === "provider" ? "provider" : "customer",
    });

    if (action === "accept") {
      negotiation.status = "locked";
      negotiation.finalAmount = offer.offerAmount;
      negotiation.finalCurrency = offer.offerCurrency;
      negotiation.acceptedOffer = offer._id;
      negotiation.acceptedBy = userId;
      negotiation.acceptedAt = new Date();
      negotiation.lockedAt = new Date();
      await negotiation.save();

      offer.offerStatus = "locked";
      await offer.save();

      await Message.updateMany(
        {
          roomId: negotiation.roomId,
          negotiationMode: true,
          offerStatus: "open",
          deletedAt: null,
        },
        { $set: { offerStatus: "superseded" } }
      );

      await Booking.updateMany(
        { _id: negotiation.booking },
        {
          $set: {
            negotiatedAmount: offer.offerAmount,
            negotiatedCurrency: offer.offerCurrency,
            negotiatedAt: negotiation.acceptedAt,
            negotiationLocked: true,
          },
        }
      );
    } else {
      negotiation.status = "open";
      await negotiation.save();
    }

    const data = serializeRoomMessage(await populateRoomMessageQuery(Message.findById(responseMessage._id)));
    emitMessageCreated(data);

    return res.status(200).json({
      success: true,
      message: action === "accept" ? "Offer accepted and price locked" : "Offer rejected",
      negotiation,
      offer: serializeRoomMessage(offer),
      response: data,
      data: responseMessage,
    });
  } catch (error) {
    return sendControllerError(res, "Respond Negotiation Offer Error", error);
  }
};

// =====================================================
// GET NEGOTIATIONS
//
// GET /api/chat/negotiations
// =====================================================

export const getNegotiations =
  async (req, res) => {
    try {
      const userId =
        getAuthenticatedUserId(
          req
        );

      if (
        !userId ||
        !isValidObjectId(
          userId
        )
      ) {
        return sendError(
          res,
          401,
          "Authentication required"
        );
      }

      const messages =
        await populateRoomMessageQuery(
          Message.find({
            negotiationMode: true,

            roomId: {
              $regex:
                "^negotiation:",
            },

            deletedAt: null,

            $or: [
              {
                senderId:
                  userId,
              },
              {
                receiverId:
                  userId,
              },
            ],
          }).sort({
            createdAt: -1,
          })
        );

      const roomsById =
        new Map();

      for (
        const document of
        messages
      ) {
        const message =
          serializeRoomMessage(
            document
          );

        if (!message) {
          continue;
        }

        const roomId =
          normalizeString(
            message.roomId
          );

        if (!roomId) {
          continue;
        }

        if (
          roomsById.has(
            roomId
          )
        ) {
          const existing =
            roomsById.get(
              roomId
            );

          if (
            message.receiverId ===
              userId &&
            message.isRead !== true
          ) {
            existing.unreadCount +=
              1;
          }

          continue;
        }

        const isCurrentUserSender =
          message.senderId ===
          userId;

        roomsById.set(
          roomId,
          {
            id:
              roomId,

            roomId,

            chatRoomId:
              roomId,

            type:
              "negotiation",

            chatType:
              "negotiation",

            negotiationMode:
              true,

            serviceId:
              message.serviceId ||
              "",

            participantId:
              isCurrentUserSender
                ? message.receiverId
                : message.senderId,

            participant:
              isCurrentUserSender
                ? message.receiverId
                : message.senderId,

            lastMessage:
              message.message ||
              "",

            latestMessage:
              message,

            lastMessageAt:
              message.createdAt ||
              message.updatedAt ||
              new Date(),

            unreadCount:
              message.receiverId ===
                userId &&
              message.isRead !== true
                ? 1
                : 0,

            chatEnabled:
              true,

            readOnly:
              false,
          }
        );
      }

      const rooms = [
        ...roomsById.values(),
      ];

      return res.status(200).json({
        success: true,

        message:
          "Negotiation conversations fetched successfully",

        negotiations:
          rooms,

        rooms,

        conversations:
          rooms,

        data:
          rooms,

        count:
          rooms.length,
      });
    } catch (error) {
      return sendControllerError(
        res,
        "Get Negotiations Error",
        error
      );
    }
  };

// =====================================================
// GET USER ROOMS
//
// GET /api/chat/rooms
//
// IMPORTANT:
//
// NO otpVerified:true FILTER.
// =====================================================

export const getUserRooms = async (
  req,
  res
) => {
  try {
    const userId =
      getAuthenticatedUserId(req);

    const role =
      getAuthenticatedUserRole(
        req
      );

    if (
      !userId ||
      !isValidObjectId(userId)
    ) {
      return sendError(
        res,
        401,
        "Authentication required"
      );
    }

    // =================================================
    // BOOKING ROOMS
    // =================================================

    const bookings =
      await Booking.find({
        $or: [
          {
            user:
              userId,
          },
          {
            customer:
              userId,
          },
          {
            provider:
              userId,
          },
        ],

        deletedAt: null,
      })
        .populate(
          "user",
          "firstName lastName name fullName email phone mobile profileImage role isOnline"
        )
        .populate(
          "customer",
          "firstName lastName name fullName email phone mobile profileImage role isOnline"
        )
        .populate(
          "provider",
          "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
        )
        .populate(
          "service",
          "name title image imageUrl images"
        )
        .sort({
          updatedAt: -1,
        });

    const rooms = [];

    for (
      const booking of
      bookings
    ) {
      const participantData =
        getBookingParticipantData(
          booking,
          userId
        );

      const isAdmin =
        role === "admin" ||
        role ===
          "super_admin";

      if (
        !participantData.hasAccess &&
        !isAdmin
      ) {
        continue;
      }

      const canWrite =
        canUseBookingChat(
          booking
        );

      const canReadHistory =
        canViewBookingChatHistory(
          booking
        );

      if (
        !canWrite &&
        !canReadHistory
      ) {
        continue;
      }

      const bookingId =
        booking._id.toString();

      const roomId =
        normalizeBookingRoomId(
          booking.chatRoomId ||
            bookingId
        );

      if (!roomId) {
        continue;
      }

      const latestMessageDocument =
        await populateRoomMessageQuery(
          Message.findOne({
            bookingId:
              booking._id,

            $or: [
              {
                senderId:
                  userId,
              },
              {
                receiverId:
                  userId,
              },
            ],

            deletedAt:
              null,
          }).sort({
            createdAt:
              -1,
          })
        );

      const latestMessage =
        serializeRoomMessage(
          latestMessageDocument
        );

      const unreadCount =
        await Message.countDocuments({
          bookingId:
            booking._id,

          receiverId:
            userId,

          isRead: {
            $ne:
              true,
          },

          deletedForReceiver: {
            $ne:
              true,
          },

          deletedAt:
            null,
        });

      const bookingValue =
        asPlainObject(
          booking
        );

      rooms.push({
        id:
          roomId,

        roomId,

        chatRoomId:
          roomId,

        bookingId,

        bookingNumber:
          booking.bookingNumber ||
          "",

        type:
          "booking",

        chatType:
          "booking",

        negotiationMode:
          false,

        status:
          booking.status,

        chatEnabled:
          canWrite,

        readOnly:
          !canWrite &&
          canReadHistory,

        participantId:
          participantData
            .otherUserId,

        participant:
          participantData
            .otherUser,

        user:
          participantData
            .otherUser,

        customer:
          bookingValue.customer ||
          bookingValue.user,

        provider:
          bookingValue.provider,

        service:
          bookingValue.service,

        lastMessage:
          latestMessage?.message ||
          "",

        lastMessageAt:
          latestMessage?.createdAt ||
          booking.updatedAt ||
          booking.createdAt,

        unreadCount,

        latestMessage,
      });
    }

    // =================================================
    // NEGOTIATION ROOMS
    // =================================================

    const negotiationMessages =
      await populateRoomMessageQuery(
        Message.find({
          negotiationMode:
            true,

          roomId: {
            $regex:
              "^negotiation:",
          },

          deletedAt:
            null,

          $or: [
            {
              senderId:
                userId,
            },
            {
              receiverId:
                userId,
            },
          ],
        }).sort({
          createdAt:
            -1,
        })
      );

    const negotiationRooms =
      new Map();

    for (
      const document of
      negotiationMessages
    ) {
      const message =
        serializeRoomMessage(
          document
        );

      if (!message) {
        continue;
      }

      const roomId =
        normalizeString(
          message.roomId
        );

      if (!roomId) {
        continue;
      }

      if (
        negotiationRooms.has(
          roomId
        )
      ) {
        const existing =
          negotiationRooms.get(
            roomId
          );

        if (
          message.receiverId ===
            userId &&
          message.isRead !== true
        ) {
          existing.unreadCount +=
            1;
        }

        continue;
      }

      const senderIsCurrentUser =
        message.senderId ===
        userId;

      negotiationRooms.set(
        roomId,
        {
          id:
            roomId,

          roomId,

          chatRoomId:
            roomId,

          type:
            "negotiation",

          chatType:
            "negotiation",

          negotiationMode:
            true,

          serviceId:
            message.serviceId ||
            "",

          participantId:
            senderIsCurrentUser
              ? message.receiverId
              : message.senderId,

          participant:
            senderIsCurrentUser
              ? message.receiver
              : message.sender,

          user:
            senderIsCurrentUser
              ? message.receiver
              : message.sender,

          customer:
            senderIsCurrentUser
              ? message.sender
              : message.receiver,

          provider:
            senderIsCurrentUser
              ? message.receiver
              : message.sender,

          lastMessage:
            message.message ||
            "",

          lastMessageAt:
            message.createdAt ||
            new Date(),

          latestMessage:
            message,

          unreadCount:
            message.receiverId ===
              userId &&
            message.isRead !== true
              ? 1
              : 0,

          chatEnabled:
            true,

          readOnly:
            false,
        }
      );
    }

    rooms.push(
      ...negotiationRooms.values()
    );

    rooms.sort(
      (
        firstRoom,
        secondRoom
      ) => {
        const firstDate =
          new Date(
            firstRoom
              .lastMessageAt ||
              0
          ).getTime();

        const secondDate =
          new Date(
            secondRoom
              .lastMessageAt ||
              0
          ).getTime();

        return (
          secondDate -
          firstDate
        );
      }
    );

    return res.status(200).json({
      success: true,

      message:
        "Chat rooms fetched successfully",

      rooms,

      conversations:
        rooms,

      data:
        rooms,

      count:
        rooms.length,
    });
  } catch (error) {
    return sendControllerError(
      res,
      "Get Chat Rooms Error",
      error
    );
  }
};

// =====================================================
// SEND COMMON ROOM MESSAGE
//
// POST /api/chat/room
//
// Used for BOTH:
//
// booking:<bookingId>
// negotiation:<conversationId>
// =====================================================

export const sendRoomMessage = async (
  req,
  res
) => {
  try {
    const senderId =
      getAuthenticatedUserId(
        req
      );

    const senderRole =
      getAuthenticatedUserRole(
        req
      );

    if (
      !senderId ||
      !isValidObjectId(
        senderId
      )
    ) {
      return sendError(
        res,
        401,
        "Authentication required"
      );
    }

    const requestedRoomId =
      normalizeString(
        req.body.roomId ||
          req.body.chatRoomId
      );

    if (!requestedRoomId) {
      return sendError(
        res,
        400,
        "Chat room ID is required"
      );
    }

    const message =
      normalizeString(
        req.body.message ||
          req.body.text ||
          req.body.content
      );

    if (!message) {
      return sendError(
        res,
        400,
        "Message is required"
      );
    }

    if (
      message.length >
      5000
    ) {
      return sendError(
        res,
        400,
        "Message cannot exceed 5000 characters"
      );
    }

    const requestedReceiverId =
      normalizeString(
        req.body.receiverId ||
          req.body.receiver
      );

    const negotiationMode =
      normalizeBoolean(
        req.body.negotiationMode,
        isNegotiationRoom(
          requestedRoomId
        )
      );

    const messageType =
      normalizeString(
        req.body.messageType,
        "text"
      ).toLowerCase();

    // =================================================
    // NEGOTIATION MESSAGE
    // =================================================

    if (
      negotiationMode ||
      isNegotiationRoom(
        requestedRoomId
      )
    ) {
      const roomId =
        normalizeNegotiationRoomId(
          requestedRoomId
        );

      if (!roomId) {
        return sendError(
          res,
          400,
          "A valid negotiation room is required"
        );
      }

      if (
        !requestedReceiverId ||
        !isValidObjectId(
          requestedReceiverId
        )
      ) {
        return sendError(
          res,
          400,
          "A valid receiver ID is required"
        );
      }

      if (
        requestedReceiverId ===
        senderId
      ) {
        return sendError(
          res,
          400,
          "You cannot send a message to yourself"
        );
      }

      const serviceId =
        normalizeString(
          req.body.serviceId
        );

      if (
        serviceId &&
        !isValidObjectId(
          serviceId
        )
      ) {
        return sendError(
          res,
          400,
          "Invalid service ID"
        );
      }

      const createdMessage =
        await Message.create({
          roomId,

          senderId,

          receiverId:
            requestedReceiverId,

          sender:
            senderId,

          receiver:
            requestedReceiverId,

          serviceId:
            serviceId ||
            undefined,

          negotiationMode:
            true,

          message,

          text:
            message,

          content:
            message,

          messageType,

          senderRole:
            senderRole ===
            "user"
              ? "customer"
              : senderRole,

          isRead:
            false,

          read:
            false,

          delivered:
            true,

          deliveredAt:
            new Date(),
        });

      const populatedMessage =
        await populateRoomMessageQuery(
          Message.findById(
            createdMessage._id
          )
        );

      const data =
        serializeRoomMessage(
          populatedMessage ||
            createdMessage
        );

      emitMessageCreated(
        data
      );

      return res.status(201).json({
        success: true,

        message:
          "Room message sent successfully",

        chatMessage:
          data,

        savedMessage:
          data,

        data,
      });
    }

    // =================================================
    // BOOKING MESSAGE
    // =================================================

    const bookingId =
      extractBookingId(
        requestedRoomId,
        req.body.bookingId
      );

    if (
      !bookingId ||
      !isValidObjectId(
        bookingId
      )
    ) {
      return sendError(
        res,
        400,
        "A valid booking ID is required"
      );
    }

    const access =
      await validateBookingChatAccess({
        bookingId,

        currentUserId:
          senderId,

        role:
          senderRole,

        requireWriteAccess:
          true,
      });

    if (!access.success) {
      return sendError(
        res,
        access.statusCode,
        access.message
      );
    }

    if (
      !access.participantData
        .hasAccess &&
      senderRole !== "admin" &&
      senderRole !==
        "super_admin"
    ) {
      return sendError(
        res,
        403,
        "Only booking participants can send chat messages"
      );
    }

    const receiverId =
      access.participantData
        .otherUserId;

    if (
      !receiverId ||
      !isValidObjectId(
        receiverId
      )
    ) {
      return sendError(
        res,
        400,
        "Booking chat receiver is unavailable"
      );
    }

    if (
      receiverId === senderId
    ) {
      return sendError(
        res,
        400,
        "Invalid booking chat participants"
      );
    }

    if (
      requestedReceiverId &&
      requestedReceiverId !==
        receiverId
    ) {
      return sendError(
        res,
        403,
        "Receiver is not a participant in this booking"
      );
    }

    const roomId =
      access.roomId;

    const serviceId =
      getDocumentId(
        access.booking.service
      );

    const createdMessage =
      await Message.create({
        bookingId,

        roomId,

        serviceId:
          serviceId ||
          undefined,

        senderId,

        receiverId,

        sender:
          senderId,

        receiver:
          receiverId,

        negotiationMode:
          false,

        message,

        text:
          message,

        content:
          message,

        messageType,

        senderRole:
          senderRole ===
          "user"
            ? "customer"
            : senderRole,

        isRead:
          false,

        read:
          false,

        delivered:
          true,

        deliveredAt:
          new Date(),
      });

    const populatedMessage =
      await populateRoomMessageQuery(
        Message.findById(
          createdMessage._id
        )
      );

    const data =
      serializeRoomMessage(
        populatedMessage ||
          createdMessage
      );

    emitMessageCreated(
      data
    );

    return res.status(201).json({
      success: true,

      message:
        "Room message sent successfully",

      chatMessage:
        data,

      savedMessage:
        data,

      data,
    });
  } catch (error) {
    return sendControllerError(
      res,
      "Send Room Message Error",
      error
    );
  }
};

// =====================================================
// GET ROOM MESSAGES
//
// GET /api/chat/room/:roomId
//
// Supports booking and negotiation rooms.
// =====================================================

export const getRoomMessages = async (
  req,
  res
) => {
  try {
    const currentUserId =
      getAuthenticatedUserId(
        req
      );

    const currentRole =
      getAuthenticatedUserRole(
        req
      );

    if (
      !currentUserId ||
      !isValidObjectId(
        currentUserId
      )
    ) {
      return sendError(
        res,
        401,
        "Authentication required"
      );
    }

    const requestedRoomId =
      normalizeString(
        req.params.roomId
      );

    const {
      page,
      limit,
      skip,
    } = getPagination(req);

    // =================================================
    // NEGOTIATION ROOM
    // =================================================

    if (
      isNegotiationRoom(
        requestedRoomId
      )
    ) {
      const roomId =
        normalizeNegotiationRoomId(
          requestedRoomId
        );

      if (!roomId) {
        return sendError(
          res,
          400,
          "A valid negotiation room is required"
        );
      }

      const filter = {
        roomId,

        negotiationMode:
          true,

        deletedAt:
          null,

        $or: [
          {
            senderId:
              currentUserId,
          },
          {
            receiverId:
              currentUserId,
          },
        ],
      };

      const [
        total,
        messages,
      ] = await Promise.all([
        Message.countDocuments(
          filter
        ),

        populateRoomMessageQuery(
          Message.find(filter)
            .sort({
              createdAt:
                -1,
            })
            .skip(skip)
            .limit(limit)
        ),
      ]);

      const data =
        messages
          .reverse()
          .map(
            serializeRoomMessage
          )
          .filter(Boolean);

      return res.status(200).json({
        success: true,

        message:
          "Negotiation messages fetched successfully",

        roomId,

        negotiationMode:
          true,

        chatEnabled:
          true,

        readOnly:
          false,

        messages:
          data,

        data,

        count:
          data.length,

        pagination: {
          page,
          limit,
          total,

          totalPages:
            Math.ceil(
              total / limit
            ),

          hasNextPage:
            page * limit <
            total,

          hasPreviousPage:
            page > 1,
        },
      });
    }

    // =================================================
    // BOOKING ROOM
    // =================================================

    const bookingId =
      extractBookingId(
        requestedRoomId,
        req.query.bookingId
      );

    if (
      !bookingId ||
      !isValidObjectId(
        bookingId
      )
    ) {
      return sendError(
        res,
        400,
        "A valid booking room is required"
      );
    }

    const access =
      await validateBookingChatAccess({
        bookingId,

        currentUserId,

        role:
          currentRole,
      });

    if (!access.success) {
      return sendError(
        res,
        access.statusCode,
        access.message
      );
    }

    const accessFilter =
      currentRole === "admin" ||
      currentRole ===
        "super_admin"
        ? {}
        : {
            $or: [
              {
                senderId:
                  currentUserId,
              },
              {
                receiverId:
                  currentUserId,
              },
            ],
          };

    const filter = {
      bookingId,

      deletedAt:
        null,

      ...accessFilter,
    };

    const [
      total,
      messages,
    ] = await Promise.all([
      Message.countDocuments(
        filter
      ),

      populateRoomMessageQuery(
        Message.find(filter)
          .sort({
            createdAt:
              -1,
          })
          .skip(skip)
          .limit(limit)
      ),
    ]);

    const data =
      messages
        .reverse()
        .map(
          serializeRoomMessage
        )
        .filter(Boolean);

    return res.status(200).json({
      success: true,

      message:
        "Room messages fetched successfully",

      roomId:
        access.roomId,

      bookingId,

      chatEnabled:
        access.chatEnabled ===
        true,

      readOnly:
        access.readOnly ===
        true,

      messages:
        data,

      data,

      count:
        data.length,

      pagination: {
        page,
        limit,
        total,

        totalPages:
          Math.ceil(
            total / limit
          ),

        hasNextPage:
          page * limit <
          total,

        hasPreviousPage:
          page > 1,
      },
    });
  } catch (error) {
    return sendControllerError(
      res,
      "Get Room Messages Error",
      error
    );
  }
};

// =====================================================
// MARK ONE MESSAGE AS READ
// =====================================================

export const markMessageAsRead =
  async (req, res) => {
    try {
      const userId =
        getAuthenticatedUserId(
          req
        );

      const messageId =
        normalizeString(
          req.params.messageId
        );

      if (
        !userId ||
        !isValidObjectId(
          userId
        )
      ) {
        return sendError(
          res,
          401,
          "Authentication required"
        );
      }

      if (
        !messageId ||
        !isValidObjectId(
          messageId
        )
      ) {
        return sendError(
          res,
          400,
          "A valid message ID is required"
        );
      }

      let message =
        await Message.findById(
          messageId
        );

      if (!message) {
        return sendError(
          res,
          404,
          "Message not found"
        );
      }

      const receiverId =
        getDocumentId(
          message.receiverId ||
            message.receiver
        );

      if (
        receiverId !==
        userId
      ) {
        return sendError(
          res,
          403,
          "Only the receiver can mark this message as read"
        );
      }

      const now =
        new Date();

      message.isRead =
        true;

      message.read =
        true;

      message.readAt =
        message.readAt ||
        now;

      message.delivered =
        true;

      message.deliveredAt =
        message.deliveredAt ||
        now;

      await message.save();

      message =
        await populateRoomMessageQuery(
          Message.findById(
            message._id
          )
        );

      const data =
        serializeRoomMessage(
          message
        );

      emitReadReceipt(
        data
      );

      return res.status(200).json({
        success: true,

        message:
          "Message marked as read",

        chatMessage:
          data,

        data,
      });
    } catch (error) {
      return sendControllerError(
        res,
        "Mark Message Read Error",
        error
      );
    }
  };

// =====================================================
// MARK ROOM MESSAGES AS READ
//
// Booking + negotiation rooms.
// =====================================================

export const markRoomMessagesAsRead =
  async (req, res) => {
    try {
      const userId =
        getAuthenticatedUserId(
          req
        );

      const role =
        getAuthenticatedUserRole(
          req
        );

      if (
        !userId ||
        !isValidObjectId(
          userId
        )
      ) {
        return sendError(
          res,
          401,
          "Authentication required"
        );
      }

      const requestedRoomId =
        normalizeString(
          req.params.roomId
        );

      if (
        isNegotiationRoom(
          requestedRoomId
        )
      ) {
        const roomId =
          normalizeNegotiationRoomId(
            requestedRoomId
          );

        const now =
          new Date();

        const result =
          await Message.updateMany(
            {
              roomId,

              negotiationMode:
                true,

              receiverId:
                userId,

              isRead: {
                $ne:
                  true,
              },

              deletedAt:
                null,
            },
            {
              $set: {
                isRead:
                  true,

                read:
                  true,

                readAt:
                  now,

                delivered:
                  true,

                deliveredAt:
                  now,
              },
            }
          );

        const receipt = {
          roomId,

          receiverId:
            userId,

          readAt:
            now,

          modifiedCount:
            result.modifiedCount ||
            0,
        };

        emitSocketEvent(
          [
            roomId,
            `user:${userId}`,
            `provider:${userId}`,
          ],
          "roomMessagesRead",
          receipt
        );

        return res.status(200).json({
          success: true,

          message:
            "Room messages marked as read",

          roomId,

          modifiedCount:
            result.modifiedCount ||
            0,

          data:
            receipt,
        });
      }

      const bookingId =
        extractBookingId(
          requestedRoomId,

          req.body.bookingId ||
            req.query.bookingId
        );

      if (
        !bookingId ||
        !isValidObjectId(
          bookingId
        )
      ) {
        return sendError(
          res,
          400,
          "A valid booking room is required"
        );
      }

      const access =
        await validateBookingChatAccess({
          bookingId,

          currentUserId:
            userId,

          role,
        });

      if (!access.success) {
        return sendError(
          res,
          access.statusCode,
          access.message
        );
      }

      const now =
        new Date();

      const result =
        await Message.updateMany(
          {
            bookingId,

            receiverId:
              userId,

            isRead: {
              $ne:
                true,
            },

            deletedAt:
              null,
          },
          {
            $set: {
              isRead:
                true,

              read:
                true,

              readAt:
                now,

              delivered:
                true,

              deliveredAt:
                now,
            },
          }
        );

      const receipt = {
        roomId:
          access.roomId,

        bookingId,

        receiverId:
          userId,

        readAt:
          now,

        modifiedCount:
          result.modifiedCount ||
          0,
      };

      emitSocketEvent(
        [
          access.roomId,

          `${BOOKING_ROOM_PREFIX}${bookingId}`,

          `user:${access.participantData.otherUserId}`,

          `provider:${access.participantData.otherUserId}`,
        ],
        "roomMessagesRead",
        receipt
      );

      return res.status(200).json({
        success: true,

        message:
          "Room messages marked as read",

        roomId:
          access.roomId,

        bookingId,

        modifiedCount:
          result.modifiedCount ||
          0,

        data:
          receipt,
      });
    } catch (error) {
      return sendControllerError(
        res,
        "Mark Room Read Error",
        error
      );
    }
  };

// =====================================================
// UNREAD COUNT
// =====================================================

export const getUnreadMessageCount =
  async (req, res) => {
    try {
      const userId =
        getAuthenticatedUserId(
          req
        );

      if (
        !userId ||
        !isValidObjectId(
          userId
        )
      ) {
        return sendError(
          res,
          401,
          "Authentication required"
        );
      }

      const bookingId =
        normalizeString(
          req.query.bookingId
        );

      const filter = {
        receiverId:
          userId,

        isRead: {
          $ne:
            true,
        },

        deletedForReceiver: {
          $ne:
            true,
        },

        deletedAt:
          null,
      };

      if (bookingId) {
        if (
          !isValidObjectId(
            bookingId
          )
        ) {
          return sendError(
            res,
            400,
            "Invalid booking identifier"
          );
        }

        filter.bookingId =
          bookingId;
      }

      const count =
        await Message.countDocuments(
          filter
        );

      return res.status(200).json({
        success: true,

        message:
          "Unread message count fetched successfully",

        count,

        unreadCount:
          count,

        data: {
          count,

          unreadCount:
            count,
        },
      });
    } catch (error) {
      return sendControllerError(
        res,
        "Unread Message Count Error",
        error
      );
    }
  };

// =====================================================
// LEGACY DIRECT MESSAGE
//
// POST /api/chat
//
// Keep only for old direct-chat compatibility.
// New Customer + Provider code should use:
//
// POST /api/chat/room
// =====================================================

export const sendMessage = async (
  req,
  res
) => {
  try {
    const senderId =
      getAuthenticatedUserId(
        req
      );

    if (
      !senderId ||
      !isValidObjectId(
        senderId
      )
    ) {
      return sendError(
        res,
        401,
        "Authentication required"
      );
    }

    const receiverId =
      normalizeString(
        req.body.receiverId ||
          req.body.receiver
      );

    const message =
      normalizeString(
        req.body.message ||
          req.body.text ||
          req.body.content
      );

    if (
      !receiverId ||
      !isValidObjectId(
        receiverId
      )
    ) {
      return sendError(
        res,
        400,
        "A valid receiver ID is required"
      );
    }

    if (!message) {
      return sendError(
        res,
        400,
        "Message is required"
      );
    }

    if (
      message.length >
      5000
    ) {
      return sendError(
        res,
        400,
        "Message cannot exceed 5000 characters"
      );
    }

    if (
      receiverId ===
      senderId
    ) {
      return sendError(
        res,
        400,
        "You cannot send a message to yourself"
      );
    }

    const chat =
      await Chat.create({
        sender:
          senderId,

        receiver:
          receiverId,

        message,
      });

    const populatedChat =
      await Chat.findById(
        chat._id
      )
        .populate(
          "sender",
          "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
        )
        .populate(
          "receiver",
          "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
        );

    const data =
      serializeDirectMessage(
        populatedChat ||
        chat
      );

    emitSocketEvent(
      [
        `user:${senderId}`,
        `user:${receiverId}`,
        `provider:${senderId}`,
        `provider:${receiverId}`,
      ],
      "newMessage",
      data
    );

    return res.status(201).json({
      success: true,

      message:
        "Message sent successfully",

      chat:
        data,

      data,
    });
  } catch (error) {
    return sendControllerError(
      res,
      "Send Message Error",
      error
    );
  }
};

// =====================================================
// LEGACY DIRECT MESSAGES
//
// GET /api/chat/:userId
// =====================================================

export const getMessages = async (
  req,
  res
) => {
  try {
    const authenticatedUserId =
      getAuthenticatedUserId(
        req
      );

    if (
      !authenticatedUserId ||
      !isValidObjectId(
        authenticatedUserId
      )
    ) {
      return sendError(
        res,
        401,
        "Authentication required"
      );
    }

    const userId =
      normalizeString(
        req.params.userId
      );

    if (
      !userId ||
      !isValidObjectId(
        userId
      )
    ) {
      return sendError(
        res,
        400,
        "A valid user ID is required"
      );
    }

    const {
      page,
      limit,
      skip,
    } = getPagination(req);

    const filter = {
      $or: [
        {
          sender:
            authenticatedUserId,

          receiver:
            userId,
        },
        {
          sender:
            userId,

          receiver:
            authenticatedUserId,
        },
      ],
    };

    const [
      total,
      chats,
    ] = await Promise.all([
      Chat.countDocuments(
        filter
      ),

      Chat.find(filter)
        .populate(
          "sender",
          "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
        )
        .populate(
          "receiver",
          "firstName lastName name fullName email phone mobile profileImage role businessName shopName isOnline"
        )
        .sort({
          createdAt:
            -1,
        })
        .skip(skip)
        .limit(limit),
    ]);

    const data =
      chats
        .reverse()
        .map(
          serializeDirectMessage
        )
        .filter(Boolean);

    return res.status(200).json({
      success: true,

      message:
        "Messages fetched successfully",

      messages:
        data,

      chats:
        data,

      data,

      count:
        data.length,

      pagination: {
        page,
        limit,
        total,

        totalPages:
          Math.ceil(
            total / limit
          ),

        hasNextPage:
          page * limit <
          total,

        hasPreviousPage:
          page > 1,
      },
    });
  } catch (error) {
    return sendControllerError(
      res,
      "Get Messages Error",
      error
    );
  }
};