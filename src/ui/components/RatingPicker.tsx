import { useState } from 'react';
import { RATINGS, type Rating } from '../../core/model';
import { RATING_LABEL } from '../labels';
import { useApp } from '../state/store';
import { ConfirmDialog } from './Dialog';
import { Segmented } from './kit';

/** Rating selector. Choosing Mature the first time asks the user to confirm they are an adult. */
export function RatingPicker({ value, onChange }: { value: Rating; onChange: (r: Rating) => void }) {
  const confirmed = useApp((s) => s.settings.matureConfirmed);
  const updateSettings = useApp((s) => s.updateSettings);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Segmented
        label="Audience rating"
        value={value}
        options={RATINGS.map((r) => ({ value: r, label: RATING_LABEL[r] }))}
        onChange={(r) => (r === 'mature' && !confirmed ? setAsking(true) : onChange(r))}
      />
      <ConfirmDialog
        open={asking}
        title="Mature stories are for adults"
        danger={false}
        confirmLabel="I am 18 or older"
        message="The Mature rating allows adult themes in AI suggestions. Characters in any sexual content must always be adults. Please confirm that you are at least 18 years old."
        onConfirm={() => {
          updateSettings((s) => ({ ...s, matureConfirmed: true }));
          onChange('mature');
        }}
        onClose={() => setAsking(false)}
      />
    </>
  );
}
