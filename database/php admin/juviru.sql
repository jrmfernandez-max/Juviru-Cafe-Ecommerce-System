-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Nov 25, 2026 at 01:03 AM
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `juviru`
--

-- --------------------------------------------------------

--
-- Table structure for table `carts`
--

CREATE TABLE `carts` (
  `user_id` int(11) NOT NULL,
  `product_id` varchar(40) NOT NULL,
  `quantity` int(11) NOT NULL,
  `updated_at` datetime NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `courier_attendance`
--

CREATE TABLE `courier_attendance` (
  `id` int(11) NOT NULL,
  `courier_id` int(11) NOT NULL,
  `day` varchar(10) NOT NULL,
  `time_in` datetime NOT NULL,
  `time_out` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `courier_attendance`
--

INSERT INTO `courier_attendance` (`id`, `courier_id`, `day`, `time_in`, `time_out`) VALUES
(1, 2, '2026-11-25', '2026-11-24 21:08:57', '2026-11-24 23:58:52'),
(2, 6, '2026-11-25', '2026-11-24 22:47:41', '2026-11-24 22:47:45'),
(3, 6, '2026-11-25', '2026-11-24 22:47:46', '2026-11-24 23:58:40'),
(4, 5, '2026-11-25', '2026-11-24 22:48:00', '2026-11-24 23:58:27');

-- --------------------------------------------------------

--
-- Table structure for table `courier_locations`
--

CREATE TABLE `courier_locations` (
  `order_id` int(11) NOT NULL,
  `courier_id` int(11) NOT NULL,
  `lat` decimal(9,6) NOT NULL,
  `lng` decimal(9,6) NOT NULL,
  `accuracy` int(11) DEFAULT NULL,
  `updated_at` datetime NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `courier_profiles`
--

CREATE TABLE `courier_profiles` (
  `user_id` int(11) NOT NULL,
  `phone` varchar(20) NOT NULL DEFAULT '',
  `email` varchar(120) NOT NULL DEFAULT '',
  `address` varchar(160) NOT NULL DEFAULT '',
  `emergency_name` varchar(60) NOT NULL DEFAULT '',
  `emergency_relation` varchar(30) NOT NULL DEFAULT '',
  `emergency_phone` varchar(20) NOT NULL DEFAULT '',
  `employee_id` varchar(30) NOT NULL DEFAULT '',
  `vehicle_type` varchar(20) NOT NULL DEFAULT '',
  `plate_no` varchar(20) NOT NULL DEFAULT '',
  `license_no` varchar(30) NOT NULL DEFAULT '',
  `photo` varchar(80) NOT NULL DEFAULT '',
  `updated_at` datetime DEFAULT NULL,
  `addr_province` varchar(40) NOT NULL DEFAULT '',
  `addr_city` varchar(60) NOT NULL DEFAULT '',
  `addr_barangay` varchar(60) NOT NULL DEFAULT '',
  `addr_street` varchar(100) NOT NULL DEFAULT '',
  `addr_zip` varchar(10) NOT NULL DEFAULT '',
  `vehicle_model` varchar(40) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `courier_profiles`
--

INSERT INTO `courier_profiles` (`user_id`, `phone`, `email`, `address`, `emergency_name`, `emergency_relation`, `emergency_phone`, `employee_id`, `vehicle_type`, `plate_no`, `license_no`, `photo`, `updated_at`, `addr_province`, `addr_city`, `addr_barangay`, `addr_street`, `addr_zip`, `vehicle_model`) VALUES
(2, '09565012279', 'justine@gmail.com', 'Blk 194 Lot 9 Zone 6, Brgy. Bulihan, Silang, Cavite 4118', '', '', '', 'JVC-002', 'Motorcycle', 'D 915 TM', 'A04-26-005492', 'c2-268c1e3a05.jpg', '2026-11-24 23:24:58', 'Cavite', 'Silang', 'Bulihan', 'Blk 194 Lot 9 Zone 6', '4118', 'Yamaha NMAX 155 (Pearl White)'),
(5, '09565012279', 'midelvince@gmail.com', 'Blk 194 Lot 9 Zone 6, Brgy. Bulihan, Silang, Cavite 4118', '', '', '', 'JVC-001', 'Motorcycle', 'D 482 KV', 'M04-26-003817', 'c5-cde439f7d4.jpg', '2026-11-24 23:12:32', 'Cavite', 'Silang', 'Bulihan', 'Blk 194 Lot 9 Zone 6', '4118', 'Honda ADV 160 (Matte Black)'),
(6, '09565012279', 'johnrussel@gmail.com', '', '', '', '', 'JVC-003', 'Motorcycle', 'O 307 RX', 'F04-26-001725', 'c6-5ad8a194b6.jpg', '2026-11-24 23:24:34', '', '', '', '', '', 'Yamaha Aerox 155 (Racing Blue)');

-- --------------------------------------------------------

--
-- Table structure for table `delivery_proofs`
--

CREATE TABLE `delivery_proofs` (
  `id` int(11) NOT NULL,
  `order_id` int(11) NOT NULL,
  `courier_id` int(11) NOT NULL,
  `file` varchar(80) NOT NULL,
  `mime` varchar(20) NOT NULL,
  `size` int(11) NOT NULL,
  `created_at` datetime NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `login_attempts`
--

CREATE TABLE `login_attempts` (
  `id` int(11) NOT NULL,
  `ident` varchar(120) NOT NULL,
  `ip` varchar(45) NOT NULL,
  `created_at` datetime NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `login_attempts`
--

INSERT INTO `login_attempts` (`id`, `ident`, `ip`, `created_at`) VALUES
(3, 'justinevincerussel@gmai.com', '::1', '2026-11-24 21:05:56'),
(4, 'justinevincerussel@gmai.com', '::1', '2026-11-24 21:06:06'),
(10, 'vince', '::1', '2026-11-24 22:46:18'),
(11, 'russel', '::1', '2026-11-24 23:06:12');

-- --------------------------------------------------------

--
-- Table structure for table `meta`
--

CREATE TABLE `meta` (
  `k` varchar(20) NOT NULL,
  `v` int(11) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `meta`
--

INSERT INTO `meta` (`k`, `v`) VALUES
('couriers', 34),
('orders', 63),
('products', 4);

-- --------------------------------------------------------

--
-- Table structure for table `notifications`
--

CREATE TABLE `notifications` (
  `id` int(11) NOT NULL,
  `role` varchar(10) NOT NULL,
  `user_id` int(11) DEFAULT NULL,
  `order_number` varchar(20) DEFAULT NULL,
  `message` varchar(200) NOT NULL,
  `created_at` datetime NOT NULL,
  `read_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `orders`
--

CREATE TABLE `orders` (
  `id` int(11) NOT NULL,
  `number` varchar(20) NOT NULL,
  `customer_id` int(11) NOT NULL,
  `customer_name` varchar(80) NOT NULL,
  `customer_email` varchar(120) NOT NULL,
  `type` varchar(10) NOT NULL,
  `status` varchar(20) NOT NULL,
  `when_text` varchar(30) NOT NULL,
  `payment_method` varchar(10) NOT NULL,
  `payment_label` varchar(40) NOT NULL,
  `phone` varchar(20) NOT NULL DEFAULT '',
  `address` varchar(160) NOT NULL DEFAULT '',
  `paid_at` datetime DEFAULT NULL,
  `lat` decimal(9,6) DEFAULT NULL,
  `lng` decimal(9,6) DEFAULT NULL,
  `notes` varchar(160) NOT NULL DEFAULT '',
  `subtotal` decimal(10,2) NOT NULL,
  `delivery_fee` decimal(10,2) NOT NULL,
  `total` decimal(10,2) NOT NULL,
  `courier_id` int(11) DEFAULT NULL,
  `cancel_reason` varchar(160) NOT NULL DEFAULT '',
  `created_at` datetime NOT NULL,
  `status_at` datetime NOT NULL,
  `completed_at` datetime DEFAULT NULL,
  `client_key` varchar(40) DEFAULT NULL,
  `refunded_at` datetime DEFAULT NULL,
  `picked_up_at` datetime DEFAULT NULL,
  `auto_hold` tinyint(4) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `order_events`
--

CREATE TABLE `order_events` (
  `id` int(11) NOT NULL,
  `order_id` int(11) NOT NULL,
  `from_status` varchar(20) DEFAULT NULL,
  `to_status` varchar(20) NOT NULL,
  `actor_id` int(11) DEFAULT NULL,
  `actor_role` varchar(10) NOT NULL,
  `note` varchar(200) NOT NULL DEFAULT '',
  `created_at` datetime NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `order_items`
--

CREATE TABLE `order_items` (
  `id` int(11) NOT NULL,
  `order_id` int(11) NOT NULL,
  `product_id` varchar(40) NOT NULL,
  `name` varchar(60) NOT NULL,
  `price` decimal(10,2) NOT NULL,
  `quantity` int(11) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `payments`
--

CREATE TABLE `payments` (
  `id` int(11) NOT NULL,
  `order_id` int(11) NOT NULL,
  `provider` varchar(10) NOT NULL,
  `app` varchar(10) NOT NULL,
  `token` varchar(40) NOT NULL,
  `provider_ref` varchar(80) NOT NULL DEFAULT '',
  `amount_cents` int(11) NOT NULL,
  `status` varchar(12) NOT NULL,
  `created_at` datetime NOT NULL,
  `expires_at` datetime NOT NULL,
  `checked_at` datetime DEFAULT NULL,
  `paid_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `products`
--

CREATE TABLE `products` (
  `id` varchar(40) NOT NULL,
  `name` varchar(60) NOT NULL,
  `price` decimal(10,2) NOT NULL,
  `category` varchar(12) NOT NULL,
  `description` varchar(120) NOT NULL DEFAULT '',
  `image` varchar(500) NOT NULL DEFAULT '',
  `tag` varchar(20) NOT NULL DEFAULT '',
  `available` tinyint(1) NOT NULL DEFAULT 1,
  `sort_order` int(11) NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL,
  `stock` int(11) DEFAULT NULL,
  `archived` tinyint(4) NOT NULL DEFAULT 0,
  `archived_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `products`
--

INSERT INTO `products` (`id`, `name`, `price`, `category`, `description`, `image`, `tag`, `available`, `sort_order`, `created_at`, `stock`, `archived`, `archived_at`) VALUES
('butter-croissant', 'Butter Croissant', 110.00, 'pastry', 'Flaky layers · Freshly baked', 'https://wallpapers.com/images/hd/fresh-baked-croissant-isolated-igbh9ub8l2errl20.png', '', 1, 11, '2026-11-24 17:02:04', NULL, 0, NULL),
('cafe-mocha', 'Café Mocha', 155.00, 'coffee', 'Espresso · Chocolate · Whipped cream', 'https://wallpapers.com/images/hd/mocha-latte-indulgence-png-gof57-c6l3bcetzwfdlssu.png', '', 1, 7, '2026-11-24 17:02:04', NULL, 0, NULL),
('caramel-macchiato', 'Caramel Macchiato', 160.00, 'coffee', 'Espresso · Fresh milk · Caramel drizzle', 'https://wallpapers.com/images/hd/salted-caramel-latte-png-fch47-7mlgcy534t99jccv.png', '', 1, 4, '2026-11-24 17:02:04', NULL, 0, NULL),
('cheesecake-slice', 'Cheesecake Slice', 165.00, 'pastry', 'Creamy cheesecake · Graham crust · Strawberry', 'https://wallpapers.com/images/hd/cheesecake-slice-png-xrl-1l8tmgmoeugm18fp.png', '', 1, 13, '2026-11-24 17:02:04', NULL, 0, NULL),
('cinnamon-roll', 'Cinnamon Roll', 125.00, 'pastry', 'Cinnamon · Soft dough · Cream cheese', 'https://wallpapers.com/images/hd/freshly-baked-cinnamon-roll-png-06122024-fw7suckqiorpznww.png', '', 1, 12, '2026-11-24 17:02:04', NULL, 0, NULL),
('cold-brew', 'Brown Sugar Cold Brew', 160.00, 'coffee', 'Cold brew · Brown sugar · Cream', 'https://wallpapers.com/images/hd/iced-espresso-coffee-png-25-v9oexs8cl4efm7rp.png', '', 1, 2, '2026-11-24 17:02:04', NULL, 0, NULL),
('hazelnut-latte', 'Hazelnut Latte', 155.00, 'coffee', 'Espresso · Fresh milk · Hazelnut syrup', 'https://wallpapers.com/images/hd/vanilla-latte-png-jbk-n41sbjf6aeopdjly.png', 'New', 1, 6, '2026-11-24 17:02:04', NULL, 0, NULL),
('juviru-latte', 'Juviru Latte', 145.00, 'coffee', 'Espresso · Fresh milk · House blend', 'https://wallpapers.com/images/hd/iced-coffee-with-cinnamon-png-jtj-0wb9hgwdfvoaur7c.png', 'Bestseller', 1, 0, '2026-11-24 17:02:04', NULL, 0, NULL),
('mango-shake', 'Mango Shake', 140.00, 'noncoffee', 'Ripe mango · Fresh milk · Ice', 'https://wallpapers.com/images/hd/tropical-mango-smoothie-png-71-d98zso3u3xi66vxd.png', 'New', 1, 10, '2026-11-24 17:02:04', NULL, 0, NULL),
('matcha-cloud', 'Matcha Cloud', 165.00, 'noncoffee', 'Japanese matcha · Fresh milk', 'https://wallpapers.com/images/hd/matcha-latte-art-top-view-oxjlfh8j8gm5xfv6-2.png', 'Fresh pick', 1, 8, '2026-11-24 17:02:04', NULL, 0, NULL),
('sea-salt-mocha', 'Sea Salt Mocha', 155.00, 'coffee', 'Espresso · Chocolate · Sea salt foam', 'https://wallpapers.com/images/hd/coffee-cup-with-cream-png-ufp-hf1qjqij6ijpw1o9.png', '', 1, 3, '2026-11-24 17:02:04', NULL, 0, NULL),
('spanish-latte', 'Spanish Latte', 150.00, 'coffee', 'Espresso · Milk · Condensed milk', 'https://wallpapers.com/images/featured/latte-png-png-zb9gnxafat0tth6w.png', '', 1, 1, '2026-11-24 17:02:04', NULL, 0, NULL),
('strawberry-milk', 'Strawberry Milk', 145.00, 'noncoffee', 'Strawberry · Fresh milk', 'https://wallpapers.com/images/hd/strawberry-milk-smoothie-png-06252024-2abxvletuaf5i1z7.png', '', 1, 9, '2026-11-24 17:02:04', NULL, 0, NULL),
('vanilla-latte', 'Vanilla Latte', 150.00, 'coffee', 'Espresso · Fresh milk · Vanilla syrup', 'https://wallpapers.com/images/hd/vanilla-latte-png-52-2s101oq4halqm07x.png', '', 1, 5, '2026-11-24 17:02:04', NULL, 0, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `reviews`
--

CREATE TABLE `reviews` (
  `id` int(11) NOT NULL,
  `order_id` int(11) NOT NULL,
  `customer_id` int(11) NOT NULL,
  `rating` int(11) NOT NULL,
  `delivery_rating` int(11) DEFAULT NULL,
  `comment` varchar(300) NOT NULL DEFAULT '',
  `created_at` datetime NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `stock_log`
--

CREATE TABLE `stock_log` (
  `id` int(11) NOT NULL,
  `product_id` varchar(40) NOT NULL,
  `change_qty` int(11) NOT NULL,
  `stock_after` int(11) NOT NULL,
  `reason` varchar(80) NOT NULL DEFAULT '',
  `order_number` varchar(20) DEFAULT NULL,
  `actor_id` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL,
  `stock_before` int(11) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `users`
--

CREATE TABLE `users` (
  `id` int(11) NOT NULL,
  `role` varchar(10) NOT NULL,
  `name` varchar(80) NOT NULL,
  `username` varchar(30) DEFAULT NULL,
  `email` varchar(120) DEFAULT NULL,
  `password_hash` varchar(255) NOT NULL,
  `active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL,
  `available` tinyint(4) NOT NULL DEFAULT 1,
  `photo` varchar(80) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `users`
--

INSERT INTO `users` (`id`, `role`, `name`, `username`, `email`, `password_hash`, `active`, `created_at`, `available`, `photo`) VALUES
(1, 'admin', 'Administrator', 'admin', 'admin@cafe.ph', '$2y$10$rwRgjc0ee6LCmyvHbiQ5O.N8bk/EcUHjRfFFaE08nfih2Z8PPM1c.', 1, '2026-11-24 17:02:05', 1, ''),
(2, 'courier', 'Justine Arciaga', 'justine', 'justine@gmail.com', '$2y$10$SjerOoGJ.Skb65T2QVSRLuushHxp68YEP33LvOFnI/SlMuF5JW.Le', 1, '2026-11-24 17:02:05', 0, ''),
(3, 'customer', 'Aaron Muro', NULL, 'bigaaron@gmail.com', '$2y$10$Wldf2GeEeXl6NxHV6AxDDOFOz.1JBWvW6ucf2q4mkSa0gtXIQOyHK', 1, '2026-11-24 17:04:42', 1, 'u3-f5ff158a5c.jpg'),
(4, 'staff', 'Juviru Staff', 'juviru.staff', 'juviru@staff.cafe', '$2y$10$yIZzCSUOiKInVqV2LVqHT.DnMJq.aSAirabFMAnPx1QpfVRKK9mA6', 1, '2026-11-24 20:51:28', 1, ''),
(5, 'courier', 'Vince Leonardo Midel', 'vince', 'midelvince@gmail.com', '$2y$10$0fbIqSNMhdw/pVlAYG/fRu5TK0mY9KdueJl82B90.OQ859StoZzkq', 1, '2026-11-24 22:27:05', 0, ''),
(6, 'courier', 'John Russel Fernandez', 'russel', 'johnrussel@gmail.com', '$2y$10$5EOI3rS1Qf7DNepeplakN.cFm7wWmCtW0RqII6xmhR03UBNnRKH0y', 1, '2026-11-24 22:27:05', 0, '');

--
-- Indexes for dumped tables
--

--
-- Indexes for table `carts`
--
ALTER TABLE `carts`
  ADD PRIMARY KEY (`user_id`,`product_id`);

--
-- Indexes for table `courier_attendance`
--
ALTER TABLE `courier_attendance`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `courier_locations`
--
ALTER TABLE `courier_locations`
  ADD PRIMARY KEY (`order_id`);

--
-- Indexes for table `courier_profiles`
--
ALTER TABLE `courier_profiles`
  ADD PRIMARY KEY (`user_id`);

--
-- Indexes for table `delivery_proofs`
--
ALTER TABLE `delivery_proofs`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `order_id` (`order_id`);

--
-- Indexes for table `login_attempts`
--
ALTER TABLE `login_attempts`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_login_ident` (`ident`,`created_at`),
  ADD KEY `idx_login_ip` (`ip`,`created_at`);

--
-- Indexes for table `meta`
--
ALTER TABLE `meta`
  ADD PRIMARY KEY (`k`);

--
-- Indexes for table `notifications`
--
ALTER TABLE `notifications`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `orders`
--
ALTER TABLE `orders`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_orders_number` (`number`),
  ADD UNIQUE KEY `uq_orders_client` (`customer_id`,`client_key`),
  ADD KEY `idx_orders_status` (`status`),
  ADD KEY `idx_orders_created` (`created_at`),
  ADD KEY `courier_id` (`courier_id`);

--
-- Indexes for table `order_events`
--
ALTER TABLE `order_events`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_events_order` (`order_id`,`created_at`);

--
-- Indexes for table `order_items`
--
ALTER TABLE `order_items`
  ADD PRIMARY KEY (`id`),
  ADD KEY `order_id` (`order_id`);

--
-- Indexes for table `payments`
--
ALTER TABLE `payments`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_payments_token` (`token`),
  ADD KEY `idx_payments_order` (`order_id`);

--
-- Indexes for table `products`
--
ALTER TABLE `products`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `reviews`
--
ALTER TABLE `reviews`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `order_id` (`order_id`);

--
-- Indexes for table `stock_log`
--
ALTER TABLE `stock_log`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `users`
--
ALTER TABLE `users`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_users_username` (`username`),
  ADD UNIQUE KEY `uq_users_email` (`email`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `courier_attendance`
--
ALTER TABLE `courier_attendance`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=5;

--
-- AUTO_INCREMENT for table `delivery_proofs`
--
ALTER TABLE `delivery_proofs`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=4;

--
-- AUTO_INCREMENT for table `login_attempts`
--
ALTER TABLE `login_attempts`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=13;

--
-- AUTO_INCREMENT for table `notifications`
--
ALTER TABLE `notifications`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=83;

--
-- AUTO_INCREMENT for table `orders`
--
ALTER TABLE `orders`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `order_events`
--
ALTER TABLE `order_events`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=61;

--
-- AUTO_INCREMENT for table `order_items`
--
ALTER TABLE `order_items`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=12;

--
-- AUTO_INCREMENT for table `payments`
--
ALTER TABLE `payments`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=11;

--
-- AUTO_INCREMENT for table `reviews`
--
ALTER TABLE `reviews`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `stock_log`
--
ALTER TABLE `stock_log`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `users`
--
ALTER TABLE `users`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=7;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `orders`
--
ALTER TABLE `orders`
  ADD CONSTRAINT `orders_ibfk_1` FOREIGN KEY (`customer_id`) REFERENCES `users` (`id`),
  ADD CONSTRAINT `orders_ibfk_2` FOREIGN KEY (`courier_id`) REFERENCES `users` (`id`);

--
-- Constraints for table `order_events`
--
ALTER TABLE `order_events`
  ADD CONSTRAINT `order_events_ibfk_1` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `order_items`
--
ALTER TABLE `order_items`
  ADD CONSTRAINT `order_items_ibfk_1` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `payments`
--
ALTER TABLE `payments`
  ADD CONSTRAINT `payments_ibfk_1` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
