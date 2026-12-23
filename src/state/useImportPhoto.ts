import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

/** Pick a receipt image from the library and preview it before processing. */
export function useImportPhoto(replace = false) {
  const [busy, setBusy] = useState(false);
  const pick = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false });
      if (res.canceled || !res.assets?.length) return;
      const go = replace ? router.replace : router.push;
      go({ pathname: '/scan', params: { imported: res.assets[0].uri } });
    } catch (e) {
      Alert.alert('Could not open your photos', (e as Error).message || 'Please check photo access in system settings.');
    } finally {
      setBusy(false);
    }
  }, [busy, replace]);
  return { pick, busy };
}
