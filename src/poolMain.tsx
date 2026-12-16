import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import scheduleData from './data/ncaaf-schedule.json'
import type { NcaafScheduleFile } from './ncaafSchedule'
import PoolStandingsPage from './PoolStandingsPage'
import './pool.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PoolStandingsPage schedule={scheduleData as NcaafScheduleFile} />
  </StrictMode>,
)
