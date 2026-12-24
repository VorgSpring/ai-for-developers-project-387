# Календарь звонков

A service where guests book a call with a single calendar owner. Russian terms in parentheses are the ones used in the UI.

## Language

**Owner** (Владелец):
The one person whose calendar this is and with whom calls are booked.
_Avoid_: Admin, host, user

**Guest** (Гость):
A person who books a call with the **Owner**. A guest has no account.
_Avoid_: Client, customer, user, visitor

**Slot** (Слот):
A fixed 30-minute interval within the **Working Hours** in which a call can take place. A slot is either free or taken.
_Avoid_: Time, interval, window

**Booking** (Бронь):
A **Slot** reserved by a **Guest** for a call with the **Owner**.
_Avoid_: Event, appointment, meeting, reservation

**Upcoming Booking** (Предстоящее событие):
A **Booking** that has not been cancelled and whose **Slot** has not started yet.
_Avoid_: Active booking, future event

**Cancellation** (Отмена):
The **Owner** calling off a **Booking**, which makes its **Slot** free again.
_Avoid_: Deletion, rescheduling

**Working Hours** (Рабочие часы):
The daily period, in **Owner Time**, that is divided into **Slots**.
_Avoid_: Schedule, availability

**Booking Window** (Окно записи):
The 14 consecutive days, starting tomorrow in **Owner Time**, in which **Guests** can book **Slots**.
_Avoid_: Range, horizon

**Owner Time** (Время владельца):
The time zone of the **Owner**, in which every date and time is shown to everyone.
_Avoid_: Local time, server time
