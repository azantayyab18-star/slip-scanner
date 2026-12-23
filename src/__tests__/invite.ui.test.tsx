import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import * as service from '@/services/supabase';

test('an invite opens password setup without signup or resend', async () => {
  const redeem = jest.fn(async () => undefined);
  Object.assign(jest.requireMock('@/services/supabase'), { createInviteRedemption: jest.fn(() => redeem) });
  const auth = service.requireSupabase().auth;
  jest.mocked(auth.getSession).mockResolvedValue({ data: { session: null }, error: null });
  await renderRouter('./src/app', { initialUrl: '/account?email=test%40example.com&invite=once' });
  expect(await screen.findByDisplayValue('test@example.com')).toHaveProp('editable', false);
  await fireEvent.changeText(screen.getByLabelText('Create password'), 'password123');
  await fireEvent.press(screen.getByText('Set password and join'));
  await waitFor(() => expect(redeem).toHaveBeenCalledWith('password123'));
  expect(jest.requireMock('@/services/supabase').createInviteRedemption).toHaveBeenCalledWith('test@example.com', 'once');
  expect(auth.signUp).not.toHaveBeenCalled();
  expect(auth.resend).not.toHaveBeenCalled();
});
