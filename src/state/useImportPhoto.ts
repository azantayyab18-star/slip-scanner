import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

/** Pick a receipt image from the library and send it to processing. */
export function useImportPhoto() {
  const [busy, setBusy] = useState(false);
  const pick = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false });
      if (res.canceled || !res.assets?.length) return;
      router.push({ pathname: '/process', params: { uri: res.assets[0].uri } });
    } catch (e) {
      Alert.alert('Could not open your photos', (e as Error).message || 'Please check photo access in system settings.');
    } finally {
      setBusy(false);
    }
  }, [busy]);
  return { pick, busy };
}
