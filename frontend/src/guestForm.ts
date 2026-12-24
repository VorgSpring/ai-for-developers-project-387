import { zCreateBookingRequest, type CreateBookingRequest } from '@app/shared';
import { useForm } from '@mantine/form';

export type GuestDetails = Pick<CreateBookingRequest, 'guestName' | 'guestEmail' | 'comment'>;

const { guestName, guestEmail, comment } = zCreateBookingRequest.shape;

export function useGuestForm() {
  return useForm({
    mode: 'controlled',
    initialValues: { guestName: '', guestEmail: '', comment: '' },
    validate: {
      guestName: (value) => {
        if (value.trim() === '') return 'Введите имя';
        return guestName.safeParse(value.trim()).success ? null : 'Не больше 100 символов';
      },
      guestEmail: (value) =>
        guestEmail.safeParse(value.trim()).success ? null : 'Введите корректный email',
      comment: (value) =>
        comment.safeParse(value.trim()).success ? null : 'Не больше 500 символов',
    },
    transformValues: (values) => ({
      guestName: values.guestName.trim(),
      guestEmail: values.guestEmail.trim(),
      comment: values.comment.trim() || undefined,
    }),
  });
}

export type GuestForm = ReturnType<typeof useGuestForm>;
