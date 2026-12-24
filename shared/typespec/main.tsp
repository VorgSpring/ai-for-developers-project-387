import "@typespec/http";

using Http;

@service(#{ title: "Call calendar API" })
@server("/api", "Same origin as the frontend")
namespace CallCalendar;

/** The format of every API error. It never contains internal details. */
@error
model ApiError {
  error: string;
}

model HealthOk {
  status: "ok";
  database: "up";
}

model HealthError {
  status: "error";
  database: "down";
}

// Not used by the operation below: it gives both apps one type and schema for either status code.
@discriminated(#{ envelope: "none", discriminatorPropertyName: "status" })
union HealthResponse {
  ok: HealthOk,
  error: HealthError,
}

enum SlotStatus {
  free,
  taken,
}

model Slot {
  startsAt: utcDateTime;
  status: SlotStatus;
}

/** Every slot of the booking window in chronological order. */
model SlotList {
  /** IANA name of the time zone in which dates and times are shown to everyone. */
  ownerTimeZone: string;

  slotDurationMinutes: int32;
  slots: Slot[];
}

/** Lists free and taken slots of the booking window, without any guest data. */
@route("/slots")
@get
op listSlots(): SlotList | ApiError;

// The patterns also reject the NUL character, which PostgreSQL cannot store in text.
model CreateBookingRequest {
  startsAt: utcDateTime;

  @minLength(1)
  @maxLength(100)
  @pattern("^[^\\x00]*[^\\s\\x00][^\\x00]*$", "Must not be blank")
  guestName: string;

  @format("email")
  guestEmail: string;

  @maxLength(500)
  @pattern("^[^\\x00]*$")
  comment?: string;
}

model BookingConfirmation {
  id: string;
  startsAt: utcDateTime;
}

/** Books a slot. Fails with 400 when `startsAt` is not a slot of the booking window. */
@route("/bookings")
@post
op createBooking(@body body: CreateBookingRequest):
  | {
      @statusCode _: 201;
      @body body: BookingConfirmation;
    }
  | {
      @statusCode _: 400;
      @body body: ApiError;
    }
  | {
      /** The slot is already taken. */
      @statusCode _: 409;

      @body body: ApiError;
    }
  | ApiError;

model UpcomingBooking {
  id: string;
  startsAt: utcDateTime;
  guestName: string;
  guestEmail: string;
  comment?: string;
  createdAt: utcDateTime;
}

/** Bookings that are not cancelled and whose slot has not started yet, the nearest first. */
model UpcomingBookingList {
  /** IANA name of the time zone in which dates and times are shown. */
  ownerTimeZone: string;

  slotDurationMinutes: int32;
  bookings: UpcomingBooking[];
}

/** Lists upcoming bookings for the signed-in owner. */
@route("/bookings")
@get
op listUpcomingBookings():
  | UpcomingBookingList
  | {
      /** The owner is not signed in. */
      @statusCode _: 401;

      @body body: ApiError;
    }
  | ApiError;

/** Cancels an upcoming booking for the signed-in owner, which makes its slot free again. */
@route("/bookings/{id}/cancel")
@post
op cancelBooking(@path @format("uuid") id: string):
  | {
      @statusCode _: 204;
    }
  | {
      /** The owner is not signed in. */
      @statusCode _: 401;

      @body body: ApiError;
    }
  | {
      /** There is no upcoming booking with this id. */
      @statusCode _: 404;

      @body body: ApiError;
    }
  | ApiError;

model Session {
  /** Whether the request comes from the signed-in owner. */
  signedIn: boolean;
}

model SignInRequest {
  @minLength(1)
  password: string;
}

/** Reports whether the owner is signed in. */
@route("/session")
@get
op getSession(): Session | ApiError;

/** Signs the owner in and sets the session cookie. */
@route("/session")
@post
op signIn(@body body: SignInRequest):
  | {
      @statusCode _: 204;
    }
  | {
      @statusCode _: 400;
      @body body: ApiError;
    }
  | {
      /** The password is wrong. */
      @statusCode _: 401;

      @body body: ApiError;
    }
  | {
      /** Too many failed attempts from this address. */
      @statusCode _: 429;

      @body body: ApiError;
    }
  | ApiError;

/** Signs the owner out. Succeeds even when nobody is signed in. */
@route("/session")
@delete
op signOut():
  | {
      @statusCode _: 204;
    }
  | ApiError;

/** Reports whether the service and its database work. */
@route("/health")
@get
op getHealth():
  | {
      @statusCode _: 200;
      @body body: HealthOk;
    }
  | {
      @statusCode _: 503;
      @body body: HealthError;
    }
  | ApiError;
