import { Tag } from '../../components/ui'

type Kind = 'activity' | 'projection'
/** Says on every analytics view whether the numbers were recorded here or are a planning estimate. */
export const SourceTag = ({ kind = 'activity' }: { kind?: Kind }) => <Tag>{kind === 'activity' ? 'Prototype records' : 'Projection, not activity'}</Tag>
export const SourceNote = ({ kind = 'activity' }: { kind?: Kind }) => (
  <>{kind === 'activity' ? 'Counted from records in this prototype. All patients are synthetic and AI results are simulated.' : 'Planning estimates. Nothing here was measured or spent.'}</>
)
