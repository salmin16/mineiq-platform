/**
 * Sample content for the MINEIQ product surface.
 *
 * EVERYTHING IN THIS FILE IS ILLUSTRATIVE. It exists so the screens can be
 * explored before persistence lands (PLAN.md, milestone 3). The UI labels
 * every item from here as "Sample". Replace these exports with database
 * queries — do not add operational-looking data elsewhere.
 */

export interface SampleProject {
  id: string
  name: string
  type: string
  country: string
  commodity: string
  method: string
  stage: string
  disciplines: string[]
}

export const SAMPLE_PROJECTS: SampleProject[] = [
  {
    id: 'kilima-ug',
    name: 'Kilima Ridge Underground',
    type: 'Gold underground mine',
    country: 'Tanzania',
    commodity: 'Gold',
    method: 'Sublevel open stoping',
    stage: 'Production',
    disciplines: ['Underground mining', 'Ventilation', 'Geotechnical'],
  },
  {
    id: 'atacama-cu',
    name: 'Cerro Pardo Open Pit',
    type: 'Open-pit copper project',
    country: 'Chile',
    commodity: 'Copper',
    method: 'Conventional truck and shovel',
    stage: 'Pre-feasibility',
    disciplines: ['Mine planning', 'Drilling & blasting', 'Mining economics'],
  },
  {
    id: 'obuasi-shaft',
    name: 'Ashanti Belt No. 3 Shaft',
    type: 'Shaft sinking project',
    country: 'Ghana',
    commodity: 'Gold',
    method: 'Conventional shaft sinking',
    stage: 'Development',
    disciplines: ['Shaft development', 'Dewatering', 'Hoisting'],
  },
]

export const SAMPLE_DATASET_NAME = 'sample-ug-gold-daily-production.csv'

/** Illustrative 30-day production log for a fictional underground gold mine. */
export const SAMPLE_DATASET_CSV = `date,shift_tonnes_hoisted,head_grade_gpt,mill_recovery_pct,development_m,lhd_availability_pct,diesel_l
2026-10-01,2837,4.78,91.6,13.8,85.6,5116
2026-10-02,2960,4.75,92.5,15.0,87.6,5180
2026-10-03,2710,4.9,92.2,15.6,84.5,4871
2026-10-04,2780,4.44,92.0,14.4,87.8,5047
2026-10-05,2888,4.74,91.3,18.3,87.8,5342
2026-10-06,2804,4.34,91.6,14.3,87.9,5190
2026-10-07,2820,4.27,91.4,17.2,85.8,5189
2026-10-08,2898,4.08,91.8,17.4,84.0,5099
2026-10-09,1240,4.31,92.1,14.4,84.8,5282
2026-10-10,2920,4.93,92.8,15.3,87.2,4942
2026-10-11,2915,4.39,91.5,11.7,85.5,5065
2026-10-12,2976,3.89,90.8,15.0,89.2,5243
2026-10-13,2689,3.72,92.1,12.9,85.3,5306
2026-10-14,2959,4.66,92.0,n/a,89.4,5249
2026-10-15,2907,4.79,90.7,17.3,88.4,5235
2026-10-16,2682,4.38,92.4,10.5,86.7,5313
2026-10-17,2742,5.16,92.2,14.2,87.5,5254
2026-10-18,2833,4.98,91.3,13.6,87.7,5154
2026-10-19,2705,4.89,92.8,13.5,83.1,5128
2026-10-20,2733,4.44,92.8,12.2,86.2,4947
2026-10-21,2637,4.74,92.6,16.4,83.9,5173
2026-10-22,2684,,91.7,15.1,83.4,5150
2026-10-23,2701,4.68,93.2,15.2,81.0,5090
2026-10-24,2593,4.78,91.6,15.3,83.5,4740
2026-10-25,2455,4.53,92.1,15.0,79.2,5255
2026-10-26,2543,4.24,,15.3,78.1,5134
2026-10-27,2460,4.38,89.9,13.4,79.5,4963
2026-10-28,2436,4.71,92.4,17.8,74.5,5093
2026-10-29,2373,4.58,92.6,8.6,77.8,4918
2026-10-30,2427,3.82,91.9,17.1,75.1,5181
`

/** Example prompts for the Intelligence Workspace. */
export const EXAMPLE_PROMPTS = [
  'Our LHD availability dropped from 87% to 75% over two weeks and hoisted tonnes are falling. Where should we start the investigation?',
  'What powder factor should I expect for 102 mm holes on a 10 m bench in hard granite?',
  'What licence is needed to process gold tailings in Ghana?',
  'Explain the difference between CIL and CIP for a beginner.',
]
