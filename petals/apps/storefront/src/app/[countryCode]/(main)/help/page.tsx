import { Metadata } from "next"
import { getBrandConfig } from "@lib/data/brand-config"
import { getAuthHeaders } from "@lib/data/cookies"
import { getHelpFaqs, HELP_TOPICS, searchHelpFaqs, type HelpTopic } from "@lib/data/help"
import { recentOrders } from "@modules/help/order-choices"
import { GrievanceOfficer } from "@modules/help/grievance-officer"
import { HelpSearch, Questions, RecentOrders, StillNeedHelp, TOPIC_TILES, Topics } from "@modules/help/help-home"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { ErrorState, StatePanel } from "@modules/ui"

export const metadata: Metadata = {
  title: "Help centre",
  description: "Orders, delivery, returns, payments and your account: answers, and how to reach us or our grievance officer.",
}

/**
 * Help centre (#184, design canvas "Help" home). Server-rendered: search
 * (?q=, every word must match), a topic (?topic=), help with the signed-in
 * shopper's two most recent orders, topics, common questions, Still need
 * help, and the grievance officer.
 */
export default async function HelpPage(props: { searchParams: Promise<{ q?: string; topic?: string }> }) {
  const sp = await props.searchParams
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : ""
  const topic = HELP_TOPICS.includes(sp.topic as HelpTopic) ? (sp.topic as HelpTopic) : undefined
  const signedIn = "authorization" in (await getAuthHeaders())
  const [brand, faqs, results, orders] = await Promise.all([
    getBrandConfig(),
    getHelpFaqs(),
    q ? searchHelpFaqs(q) : Promise.resolve(null),
    signedIn ? recentOrders() : Promise.resolve(null),
  ])
  const recent = Array.isArray(orders) ? orders.slice(0, 2) : []
  const common = (faqs ?? []).filter((f) => f.pages.includes("common"))
  const inTopic = topic ? (faqs ?? []).filter((f) => f.pages.includes(topic)) : []
  const topicTitle = TOPIC_TILES.find((t) => t.key === topic)?.title

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-10 px-4 pb-14 pt-4 sm:gap-14 sm:px-8 sm:pb-16 sm:pt-6 lg:px-12 lg:pb-24 lg:pt-8">
      <HelpSearch q={q} />

      {q &&
        (results === null ? (
          <ErrorState headingLevel={2} title="We couldn't search help just now." primary={{ label: "Try again", href: `/help?q=${encodeURIComponent(q)}` }}>
            Please try again, or browse the topics below.
          </ErrorState>
        ) : q.length < 2 ? null : results.length ? (
          <Questions id="sr-h" title={`Answers for "${q}"`} faqs={results} />
        ) : (
          <StatePanel
            role="status"
            icon="search"
            label="0 answers"
            headingLevel={2}
            title={`No answers for "${q}" yet.`}
            primary={{ label: "Report a problem", href: "/help/new" }}
            secondary={{ label: "Browse topics", href: "/help#tp-h" }}
          >
            Try a shorter or different word, or browse the topics below. Or tell us what happened and a person will answer.
          </StatePanel>
        ))}

      {recent.length > 0 && <RecentOrders orders={recent} />}
      {!signedIn && (
        <p className="m-0 text-body-s text-ink-muted">
          About an order?{" "}
          <LocalizedClientLink href="/account" className="text-ink underline underline-offset-2">
            Sign in
          </LocalizedClientLink>{" "}
          to see help with your recent orders.
        </p>
      )}

      <Topics current={topic} />

      {topic &&
        (inTopic.length ? (
          <Questions id="tq-h" title={topicTitle ?? "Questions"} faqs={inTopic} />
        ) : (
          <p className="m-0 text-body text-ink-muted">No questions in this topic yet. Report a problem and a person will answer.</p>
        ))}

      {faqs === null ? (
        <ErrorState headingLevel={2} title="We couldn't load the questions." primary={{ label: "Try again", href: "/help" }}>
          Please try again in a moment. You can still report a problem or contact us below.
        </ErrorState>
      ) : (
        !topic && common.length > 0 && <Questions id="fq-h" title="Common questions" faqs={common} />
      )}

      <StillNeedHelp brand={brand} signedIn={signedIn} />
      <GrievanceOfficer brand={brand} />
    </div>
  )
}
