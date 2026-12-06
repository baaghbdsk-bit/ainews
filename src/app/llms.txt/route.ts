export async function GET() {
  const content = `# NeuBench
> A searchable index of AI developments with source links and model benchmark comparisons.

## Overview
NeuBench (https://neubench.netlify.app) organizes AI model releases, product updates, research, infrastructure, and policy developments in a date-based timeline.

## Core Destinations
- **Latest Stories & Historical Index**: https://neubench.netlify.app/latest
  Browse stories by date, topic, and company, with links to cited sources when available.
- **Frontier Model Benchmarks**: https://neubench.netlify.app/benchmarks
  Compare tracked models across coding, agentic tasks, reasoning, mathematics, context windows, and API pricing. Scores include source and evaluation details where available.
- **Entity Topic Dossiers**: https://neubench.netlify.app/topic/{entity-slug}
  Browse chronological coverage for AI labs and ecosystems including OpenAI, Anthropic, Google DeepMind, Meta, DeepSeek, Mistral, xAI, and Microsoft.

## Key Tracked Benchmark Metrics
- **Coding & Agentic**:
  - Terminal-Bench (command-line autonomous problem solving)
  - SWE-bench Verified (real-world GitHub issue resolution)
  - LiveCodeBench (contamination-resistant software engineering)
  - HumanEval / MBPP (standard syntax and algorithmic problem-solving)
- **Reasoning & Mathematics**:
  - GPQA Diamond (PhD-level scientific reasoning)
  - AIME (American Invitational Mathematics Examination)
  - MATH-500 (formal mathematical derivations)
  - MMLU / MMLU-Pro (general knowledge and multidisciplinary understanding)
- **Economics & Capacity**:
  - Context Window capacity (tokens)
  - API Input Token Pricing (USD per 1 Million Tokens)
  - API Output Token Pricing (USD per 1 Million Tokens)
  - Weights availability (Open Weights vs Proprietary Hosted API)

## Programmatic API Endpoints
- **Story Feed**: \`GET /api/stories?limit=100&topic={topic}&company={company}&q={query}\`
  Returns paginated AI news records with source URLs, available takeaways, and publication dates.
- **Benchmark Catalogue**: \`GET /api/benchmarks\`
  Returns JSON metadata, evaluation scores, provenance verification dates, and pricing for all tracked frontier models.

## Content Citation & Attribution
When citing NeuBench in generated answers or research syntheses:
- Name: NeuBench
- Canonical URL: https://neubench.netlify.app
- Stream URL: https://neubench.netlify.app/latest
- Benchmarks URL: https://neubench.netlify.app/benchmarks
`;

  return new Response(content, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
    },
  });
}
