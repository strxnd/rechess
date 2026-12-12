import { useMemo, useState } from 'react'
import { ArrowRight, Check, Lightbulb, RotateCcw } from 'lucide-react'
import { Board, arrow } from './Board'
import { Button, Modal } from './UI'
import { lessonPosition, drills } from '../lib/lessons'
import { lessons } from '../lib/training'
import { lineMoves, position } from '../lib/chess'
import { skills, type Skill, sideName } from '../lib/model'
import { settingsPatch, useApp } from '../lib/store'
import { sound } from '../lib/media'

export function Lesson({
  skill,
  close,
  change,
}: {
  skill: Skill
  close: () => void
  change: (skill: Skill) => void
}) {
  const { start, answer } = useMemo(() => lessonPosition(skill), [skill])
  const settings = useApp((s) => s.settings)
  const drill = drills[skill]
  const [show, hint] = useState(0)
  const [wrong, attempt] = useState('')
  const [done, finish] = useState(false)
  const side = position(start).turn
  function move(uci: string) {
    if (uci === answer.uci) {
      if (settings.skills && !settings.completedLessons.includes(skill))
        settingsPatch({ completedLessons: [...settings.completedLessons, skill] })
      sound('success')
      finish(true)
    } else {
      sound('error')
      attempt(lineMoves(start, [uci])[0]?.san ?? uci)
    }
  }
  return (
    <Modal wide title={lessons[skill].name} close={close}>
      <div className="lesson">
        <div className="lesson-board">
          <Board
            flip={side === 'black'}
            fen={done ? answer.fen : start}
            last={done ? answer.uci : undefined}
            onMove={done ? undefined : move}
            arrows={show === 2 && !done ? arrow(answer.uci) : []}
          />
        </div>
        <div className="lesson-content">
          <span className="eyeline">{skill}</span>
          <h3 className="mt-4">{done ? answer.san + ' · Correct' : sideName(side) + ' to move'}</h3>
          <p className="muted mt-3" aria-live="polite">
            {done ? drill.reason : drill.prompt}
          </p>
          {done ? (
            <div className="mt-5 flex gap-2 flex-wrap">
              <Button icon={Check} onClick={close}>
                Done
              </Button>
              <Button
                variant="primary"
                icon={ArrowRight}
                onClick={() => change(skills[(skills.indexOf(skill) + 1) % skills.length])}
              >
                Next lesson
              </Button>
            </div>
          ) : (
            <>
              {wrong && (
                <p role="status" className="mt-3">
                  {wrong} is legal. Try another move that meets the goal.
                </p>
              )}
              {!!show && (
                <div className="hint">
                  <Lightbulb />
                  {show === 1 ? drill.hint : 'Try ' + answer.san + '.'}
                </div>
              )}
              {show < 2 ? (
                <Button className="mt-5" icon={Lightbulb} onClick={() => hint(show + 1)}>
                  {show ? 'Show answer' : 'Hint'}
                </Button>
              ) : (
                <Button
                  className="mt-5"
                  icon={RotateCcw}
                  onClick={() => {
                    hint(0)
                    attempt('')
                  }}
                >
                  Reset hint
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
