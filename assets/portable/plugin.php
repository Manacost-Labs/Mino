<?php
/**
 * Plugin Name: Манакост — Поля сражений
 * Description: Добавляет прозрачный ряд существ Hearthstone с предпросмотром полных карт.
 * Version: 1.0.0
 * Requires PHP: 7.4
 * Text Domain: manacost-bg-board
 */

namespace Manacost\Battlegrounds;

defined( 'ABSPATH' ) || exit;

const SHORTCODE = 'manacost_bg_board';
const HANDLE = 'manacost-bg-board';

function enqueue_assets() {
	wp_enqueue_style( HANDLE, plugins_url( 'assets/board.css', __FILE__ ), array(), '1.0.0' );
	wp_enqueue_script( HANDLE, plugins_url( 'assets/board.js', __FILE__ ), array(), '1.0.0', true );
}

function enqueue_for_article() {
	$post = get_queried_object();
	if ( $post instanceof \WP_Post && has_shortcode( $post->post_content, SHORTCODE ) ) {
		enqueue_assets();
	}
}

function board_data() {
	static $data;
	if ( null !== $data ) {
		return $data;
	}

	$data = array();
	$path = __DIR__ . '/assets/board-data.json';
	if ( ! is_readable( $path ) ) {
		return $data;
	}

	$manifest = json_decode( file_get_contents( $path ), true );
	if ( ! is_array( $manifest ) ) {
		return $data;
	}

	foreach ( $manifest as $entry ) {
		$base = 'assets/cards/' . $entry['id'];
		$data[] = array(
			'label'      => $entry['label'],
			'cardAlt'    => $entry['cardAlt'],
			'portrait'   => esc_url_raw( plugins_url( $base . '-portrait.png', __FILE__ ) ),
			'card'       => esc_url_raw( plugins_url( $base . '.png', __FILE__ ) ),
			'cardWidth'  => (int) $entry['cardWidth'],
			'cardHeight' => (int) $entry['cardHeight'],
		);
	}
	return $data;
}

function render_board() {
	$data = board_data();
	if ( ! $data ) {
		return '';
	}
	enqueue_assets();
	$label = esc_attr__( 'Существа Полей сражений', 'manacost-bg-board' );
	$payload = wp_json_encode( $data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT );
	if ( false === $payload ) {
		return '';
	}
	$fallback = esc_url( plugins_url( 'assets/lineup-portrait.png', __FILE__ ) );
	// The HTML-safe JSON is read only by the board script. Article content does not enter it.
	return '<div class="manacost-board">'
		. '<div class="manacost-board-lineup" role="group" aria-label="' . $label . '"></div>'
		. '<script type="application/json" class="manacost-board-assets">' . $payload . '</script>'
		. '<noscript><img class="manacost-board-fallback" src="' . $fallback . '" alt="' . $label . '"></noscript>'
		. '</div>';
}

add_shortcode( SHORTCODE, __NAMESPACE__ . '\render_board' );
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\enqueue_for_article' );
