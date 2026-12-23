import { Image } from 'expo-image';
import { View } from 'react-native';
import { spacing } from '@/theme/tokens';

export function ReceiptPhotos({ uri, voucherUri, label = 'Scanned receipt' }: {
  uri: string;
  voucherUri?: string | null;
  label?: string;
}) {
  return (
    <View style={{ flex: 1, flexDirection: 'row', gap: spacing.sm }}>
      <Image source={{ uri }} style={{ flex: 1 }} contentFit="contain" accessibilityLabel={label} />
      {voucherUri && (
        <Image source={{ uri: voucherUri }} style={{ flex: 1 }} contentFit="contain" accessibilityLabel="Scanned voucher" />
      )}
    </View>
  );
}
